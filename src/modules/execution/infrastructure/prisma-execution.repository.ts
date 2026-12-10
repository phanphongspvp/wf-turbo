import { Prisma, type Execution } from '@prisma/client';
import { prisma } from '../../../shared/db/prisma.js';
import { AppError, ValidationError } from '../../../shared/errors/app-error.js';
import type {
  CreateExecutionParams,
  ExecutionListPage,
  ExecutionRepository,
} from '../application/ports.js';
import type {
  ConcurrencyPolicy,
  ExecutionRecord,
  ExecutionStatus,
  SnapshotStep,
  TriggerType,
  WorkflowSnapshot,
} from '../domain/execution-types.js';

function toExecutionRecord(row: Execution): ExecutionRecord {
  return {
    id: row.id,
    workflowId: row.workflowId,
    workflowVersion: row.workflowVersion,
    triggerType: row.triggerType as TriggerType,
    status: row.status as ExecutionStatus,
    workflowSnapshot: row.workflowSnapshot as unknown as WorkflowSnapshot,
    concurrencyPolicy: row.concurrencyPolicy as ConcurrencyPolicy,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    lockVersion: row.lockVersion,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt,
  };
}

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
    workflowSnapshot: params.workflowSnapshot as unknown as Prisma.InputJsonValue,
    triggerType: params.triggerType,
    concurrencyPolicy: params.concurrencyPolicy,
    idempotencyKey: params.idempotencyKey ?? null,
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
        return tx.execution.create({ data: toCreateData(params) });
      });
      return toExecutionRecord(row);
    } catch (err) {
      return this.resolveUniqueViolation(params, err);
    }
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
    const res = await prisma.execution.updateMany({
      where: { id: executionId, status: { in: ACTIVE_STATUSES } },
      data: cancelledData(),
    });
    return res.count === 1 ? this.findById(executionId) : null;
  }

  async listByWorkflow(
    workflowId: string,
    options: { cursor?: string; limit: number; status?: ExecutionStatus },
  ): Promise<ExecutionListPage> {
    const limit = Math.min(Math.max(options.limit, 1), 100);
    const decoded = options.cursor ? decodeCursor(options.cursor) : null;
    if (options.cursor && !decoded) {
      throw new ValidationError('Cursor không hợp lệ.', [
        { field: 'cursor', reason: 'Cursor không đúng định dạng' },
      ]);
    }

    const where: Prisma.ExecutionWhereInput = {
      workflowId,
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
      orderBy: { id: 'asc' },
      take: Math.min(Math.max(limit, 1), 200),
    });
    return rows.map((r) => ({
      ...r,
      id: r.id.toString(),
    }));
  }

  // Optimistic Locking: kiểm tra status = RUNNING và lockVersion khớp
  async markFinished(
    executionId: string,
    lockVersion: number,
    status: 'SUCCEEDED' | 'FAILED',
    errorMessage?: string,
  ): Promise<boolean> {
    const res = await prisma.execution.updateMany({
      where: {
        id: executionId,
        status: 'RUNNING',
        lockVersion,
      },
      data: {
        status,
        errorMessage: errorMessage ?? null,
        finishedAt: new Date(),
        lockedAt: null,
        lockVersion: { increment: 1 },
      },
    });
    return res.count === 1;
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
    const res = await prisma.execution.updateMany({
      where: {
        workflowId,
        status: { in: ['PENDING', 'RUNNING'] },
      },
      data: cancelledData(),
    });
    return res.count;
  }

  async createStepRecord(executionId: string, step: SnapshotStep, input: unknown): Promise<string> {
    const row = await prisma.executionStep.create({
      data: {
        executionId,
        stepKey: step.stepKey,
        stepType: step.type,
        status: 'RUNNING',
        input: input as Prisma.InputJsonValue,
        startedAt: new Date(),
      },
      select: { id: true },
    });
    return row.id;
  }

  async completeStepRecord(stepRecordId: string, output: unknown): Promise<void> {
    await prisma.executionStep.update({
      where: { id: stepRecordId },
      data: {
        status: 'SUCCEEDED',
        output: output as Prisma.InputJsonValue,
        finishedAt: new Date(),
      },
    });
  }

  async failStepRecord(stepRecordId: string, errorMessage: string): Promise<void> {
    await prisma.executionStep.update({
      where: { id: stepRecordId },
      data: {
        status: 'FAILED',
        errorMessage,
        finishedAt: new Date(),
      },
    });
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
