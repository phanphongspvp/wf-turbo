import { Prisma } from '@prisma/client';
import { toInputJson } from '../../../shared/db/json.js';
import { prisma } from '../../../shared/db/prisma.js';
import { AppError, ValidationError } from '../../../shared/errors/app-error.js';
import type {
  CreateExecutionParams,
  CreateScheduledExecutionParams,
  CreateScheduledSkippedParams,
  ExecutionListPage,
  ExecutionRepository,
  FinishOutcome,
  ScheduledCreateResult,
  ScheduledSkipResult,
} from '../application/ports.js';
import type {
  ConcurrencyPolicy,
  ExecutionRecord,
  ExecutionStatus,
  SnapshotStep,
} from '../domain/execution-types.js';
import { toExecutionRecord } from './execution.mapper.js';
import { finishExecution, type FinishOptions } from './prisma-execution.finish.js';
import * as scheduledWrites from './prisma-execution.scheduled.js';
import * as stepWrites from './prisma-execution-step.writes.js';

const ACTIVE_STATUSES: ExecutionStatus[] = ['PENDING', 'RUNNING'];
// Các policy nằm trong partial unique index uq_executions_active_per_workflow (ADR-003)
const SINGLE_ACTIVE_POLICIES: ConcurrencyPolicy[] = ['FORBID', 'REPLACE'];

// Hủy luôn tăng lock_version để Worker đang giữ job không ghi đè được kết quả (optimistic lock)
function cancelledData(): Prisma.ExecutionUpdateManyMutationInput {
  return { status: 'CANCELLED', finishedAt: new Date(), lockedAt: null, lockVersion: { increment: 1 } };
}

function toCreateData(params: CreateExecutionParams): Prisma.ExecutionUncheckedCreateInput {
  return {
    workflowId: params.workflowId,
    workflowVersion: params.workflowVersion,
    workflowSnapshot: toInputJson(params.workflowSnapshot),
    triggerType: params.triggerType,
    concurrencyPolicy: params.concurrencyPolicy,
    idempotencyKey: params.idempotencyKey ?? null,
    scheduleId: params.scheduleId ?? null,
    scheduledAt: params.scheduledAt ?? null,
    status: 'PENDING',
  };
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: Date; id: string } | null {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const [iso, id] = raw.split('|');
    if (!iso || !id) return null;
    const createdAt = new Date(iso);
    if (Number.isNaN(createdAt.getTime())) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

export class PrismaExecutionRepository implements ExecutionRepository {
  async findById(executionId: string): Promise<ExecutionRecord | null> {
    const row = await prisma.execution.findUnique({ where: { id: executionId } });
    return row ? toExecutionRecord(row) : null;
  }

  async findByIdWithSteps(
    executionId: string,
  ): Promise<(ExecutionRecord & { steps: unknown[] }) | null> {
    const row = await prisma.execution.findUnique({
      where: { id: executionId },
      include: {
        steps: { orderBy: { startedAt: 'asc' } },
      },
    });
    if (!row) return null;
    return {
      ...toExecutionRecord(row),
      steps: row.steps,
    };
  }

  async findByIdempotencyKey(
    workflowId: string,
    idempotencyKey: string,
  ): Promise<ExecutionRecord | null> {
    const row = await prisma.execution.findUnique({
      where: {
        workflowId_idempotencyKey: { workflowId, idempotencyKey },
      },
    });
    return row ? toExecutionRecord(row) : null;
  }

  async createPending(params: CreateExecutionParams): Promise<ExecutionRecord> {
    try {
      const row = await prisma.execution.create({ data: toCreateData(params) });
      return toExecutionRecord(row);
    } catch (err) {
      return this.resolveUniqueViolation(params, err);
    }
  }

  async replaceActiveAndCreatePending(params: CreateExecutionParams): Promise<ExecutionRecord> {
    try {
      const row = await prisma.$transaction(async (tx) => {
        await tx.execution.updateMany({
          where: {
            workflowId: params.workflowId,
            status: { in: ACTIVE_STATUSES },
            concurrencyPolicy: { in: SINGLE_ACTIVE_POLICIES },
          },
          data: cancelledData(),
        });
        await stepWrites.closeCancelledSteps(tx, { workflowId: params.workflowId });
        return tx.execution.create({ data: toCreateData(params) });
      });
      return toExecutionRecord(row);
    } catch (err) {
      return this.resolveUniqueViolation(params, err);
    }
  }

  createScheduledPending(params: CreateScheduledExecutionParams): Promise<ScheduledCreateResult> {
    return scheduledWrites.createScheduledPending(params);
  }

  createScheduledSkipped(params: CreateScheduledSkippedParams): Promise<ScheduledSkipResult> {
    return scheduledWrites.createScheduledSkipped(params);
  }

  /**
   * P2002 có thể đến từ 2 index: trùng Idempotency-Key (request song song cùng key → trả lại
   * execution đó) hoặc đã có execution hoạt động (FORBID/REPLACE → 409).
   */
  private async resolveUniqueViolation(
    params: CreateExecutionParams,
    err: unknown,
  ): Promise<ExecutionRecord> {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') {
      throw err;
    }
    if (params.idempotencyKey) {
      const existing = await this.findByIdempotencyKey(params.workflowId, params.idempotencyKey);
      if (existing) return existing;
    }
    const active = await prisma.execution.findFirst({
      where: {
        workflowId: params.workflowId,
        status: { in: ACTIVE_STATUSES },
        concurrencyPolicy: { in: SINGLE_ACTIVE_POLICIES },
      },
      select: { id: true },
    });
    if (active) {
      throw new AppError(
        409,
        'CONCURRENT_LIMIT_EXCEEDED',
        'Workflow đang có Execution chưa hoàn tất. Hãy chờ hoặc hủy Execution đó trước.',
        [{ field: 'activeExecutionId', reason: active.id }],
      );
    }
    throw err;
  }

  async cancel(executionId: string): Promise<ExecutionRecord | null> {
    const count = await prisma.$transaction(async (tx) => {
      const res = await tx.execution.updateMany({
        where: { id: executionId, status: { in: ACTIVE_STATUSES } },
        data: cancelledData(),
      });
      if (res.count === 1) await stepWrites.closeCancelledSteps(tx, { id: executionId });
      return res.count;
    });
    return count === 1 ? this.findById(executionId) : null;
  }

  async listByWorkflow(
    workflowId: string,
    options: { cursor?: string; limit: number; status?: ExecutionStatus },
  ): Promise<ExecutionListPage> {
    return this.listPage({ workflowId }, options);
  }

  async listByUser(
    workflowIds: string[],
    options: { cursor?: string; limit: number; status?: ExecutionStatus },
  ): Promise<ExecutionListPage> {
    return this.listPage({ workflowId: { in: workflowIds } }, options);
  }

  private async listPage(
    baseWhere: Prisma.ExecutionWhereInput,
    options: { cursor?: string; limit: number; status?: ExecutionStatus },
  ): Promise<ExecutionListPage> {
    // limit đã được route validate (min 1, max 100) → không kẹp im lặng
    const { limit } = options;
    const decoded = options.cursor ? decodeCursor(options.cursor) : null;
    if (options.cursor && !decoded) {
      throw new ValidationError('Cursor không hợp lệ.', [
        { field: 'cursor', reason: 'Cursor không đúng định dạng' },
      ]);
    }

    const where: Prisma.ExecutionWhereInput = {
      ...baseWhere,
      ...(options.status ? { status: options.status } : {}),
      ...(decoded
        ? {
            OR: [
              { createdAt: { lt: decoded.createdAt } },
              { createdAt: decoded.createdAt, id: { lt: decoded.id } },
            ],
          }
        : {}),
    };

    const rows = await prisma.execution.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];

    return {
      data: pageRows.map(toExecutionRecord),
      pagination: {
        nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
        hasMore,
      },
    };
  }

  async listLogs(executionId: string, limit: number): Promise<unknown[]> {
    const rows = await prisma.executionLog.findMany({
      where: { executionId },
      orderBy: { id: 'desc' },
      take: limit,
    });
    // Lấy `limit` dòng mới nhất nhưng trả theo thứ tự thời gian để client đọc từ trên xuống
    return rows.reverse().map((r) => ({
      ...r,
      id: r.id.toString(),
    }));
  }

  // Optimistic Locking: kiểm tra status = RUNNING và lockVersion khớp
  markFinished(
    executionId: string,
    lockVersion: number,
    status: 'SUCCEEDED' | 'FAILED',
    options?: FinishOptions,
  ): Promise<FinishOutcome> {
    return finishExecution(executionId, lockVersion, status, options);
  }

  async heartbeat(executionId: string, lockVersion: number): Promise<boolean> {
    // Dùng NOW() của DB (không dùng giờ app) để cùng đồng hồ với điều kiện hết lease của reaper
    const count = await prisma.$executeRaw`
      UPDATE executions SET locked_at = NOW()
      WHERE id = ${executionId}::uuid AND status = 'RUNNING' AND lock_version = ${lockVersion}
    `;
    return count === 1;
  }

  async cancelActiveByWorkflow(workflowId: string): Promise<number> {
    return prisma.$transaction(async (tx) => {
      const res = await tx.execution.updateMany({
        where: {
          workflowId,
          status: { in: ['PENDING', 'RUNNING'] },
        },
        data: cancelledData(),
      });
      await stepWrites.closeCancelledSteps(tx, { workflowId });
      return res.count;
    });
  }

  createStepRecord(
    executionId: string,
    attempt: number,
    step: SnapshotStep,
    input: unknown,
  ): Promise<string> {
    return stepWrites.createStepRecord(executionId, attempt, step, toInputJson(input));
  }

  completeStepRecord(stepRecordId: string, output: unknown): Promise<void> {
    return stepWrites.completeStepRecord(stepRecordId, toInputJson(output));
  }

  failStepRecord(stepRecordId: string, errorMessage: string): Promise<void> {
    return stepWrites.failStepRecord(stepRecordId, errorMessage);
  }

  abortStepRecord(stepRecordId: string, errorMessage: string): Promise<void> {
    return stepWrites.abortStepRecord(stepRecordId, errorMessage);
  }

  async appendLog(
    executionId: string,
    level: 'INFO' | 'WARN' | 'ERROR',
    message: string,
    executionStepId?: string,
  ): Promise<void> {
    await prisma.executionLog.create({
      data: {
        executionId,
        executionStepId: executionStepId ?? null,
        level,
        message,
      },
    });
  }
}
