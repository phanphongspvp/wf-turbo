import { Prisma } from '@prisma/client';
import { toInputJson } from '../../../shared/db/json.js';
import { prisma } from '../../../shared/db/prisma.js';
import type {
  CreateScheduledExecutionParams,
  CreateScheduledSkippedParams,
  ScheduledCreateResult,
  ScheduledSkipResult,
} from '../application/ports.js';
import type { ConcurrencyPolicy } from '../domain/execution-types.js';
import { toExecutionRecord } from './execution.mapper.js';
import * as stepWrites from './prisma-execution-step.writes.js';

const ACTIVE_STATUSES = ['PENDING', 'RUNNING'];
const SINGLE_ACTIVE_POLICIES: ConcurrencyPolicy[] = ['FORBID', 'REPLACE'];

function toScheduledCreateData(
  params: CreateScheduledExecutionParams,
): Prisma.ExecutionUncheckedCreateInput {
  return {
    workflowId: params.workflowId,
    workflowVersion: params.workflowVersion,
    workflowSnapshot: toInputJson(params.workflowSnapshot),
    triggerType: 'schedule',
    concurrencyPolicy: params.concurrencyPolicy,
    scheduleId: params.scheduleId,
    scheduledAt: params.scheduledAt,
    status: 'PENDING',
  };
}

async function resolveScheduledCreateError(
  params: CreateScheduledExecutionParams,
  err: unknown,
): Promise<ScheduledCreateResult> {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') {
    throw err;
  }
  const existingSlot = await prisma.execution.findFirst({
    where: { scheduleId: params.scheduleId, scheduledAt: params.scheduledAt },
    select: { id: true },
  });
  if (existingSlot) return { outcome: 'DUPLICATE_SLOT' };
  if (params.concurrencyPolicy === 'FORBID') return { outcome: 'FORBIDDEN_BY_POLICY' };
  throw err;
}

export async function createScheduledPending(
  params: CreateScheduledExecutionParams,
): Promise<ScheduledCreateResult> {
  try {
    if (params.concurrencyPolicy === 'REPLACE') {
      const row = await prisma.$transaction(async (tx) => {
        await tx.execution.updateMany({
          where: {
            workflowId: params.workflowId,
            status: { in: ACTIVE_STATUSES },
            concurrencyPolicy: { in: SINGLE_ACTIVE_POLICIES },
          },
          data: {
            status: 'CANCELLED',
            finishedAt: new Date(),
            lockedAt: null,
            lockVersion: { increment: 1 },
          },
        });
        await stepWrites.closeCancelledSteps(tx, { workflowId: params.workflowId });
        return tx.execution.create({ data: toScheduledCreateData(params) });
      });
      return { outcome: 'CREATED', execution: toExecutionRecord(row) };
    }
    const row = await prisma.execution.create({ data: toScheduledCreateData(params) });
    return { outcome: 'CREATED', execution: toExecutionRecord(row) };
  } catch (err) {
    return resolveScheduledCreateError(params, err);
  }
}

export async function createScheduledSkipped(
  params: CreateScheduledSkippedParams,
): Promise<ScheduledSkipResult> {
  try {
    const row = await prisma.execution.create({
      data: {
        workflowId: params.workflowId,
        workflowVersion: params.workflowVersion,
        workflowSnapshot: toInputJson(params.workflowSnapshot),
        triggerType: 'schedule',
        concurrencyPolicy: params.concurrencyPolicy,
        scheduleId: params.scheduleId,
        scheduledAt: params.scheduledAt,
        status: 'SKIPPED',
        errorMessage: params.reason,
        finishedAt: new Date(),
      },
    });
    return { outcome: 'CREATED', execution: toExecutionRecord(row) };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const existingSlot = await prisma.execution.findFirst({
        where: { scheduleId: params.scheduleId, scheduledAt: params.scheduledAt },
        select: { id: true },
      });
      if (existingSlot) return { outcome: 'DUPLICATE_SLOT' };
    }
    throw err;
  }
}
