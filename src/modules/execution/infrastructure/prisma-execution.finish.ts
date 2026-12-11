import type { Prisma } from '@prisma/client';
import { prisma } from '../../../shared/db/prisma.js';
import { enqueueEvent } from '../../../shared/events/outbox.js';
import type { FinishOutcome } from '../application/ports.js';

export interface FinishOptions {
  errorMessage?: string;
  retryable?: boolean;
  successEvent?: { topic: string; payload: unknown };
  failureEvent?: { topic: string; payload: unknown };
}

// Backoff lũy thừa có trần (ADR-007): 1s, 2s, 4s... tối đa 60s
function retryBackoffMs(failureCount: number): number {
  return Math.min(60_000, 1_000 * 2 ** failureCount);
}

function retryData(
  failureCount: number,
  errorMessage?: string,
): Prisma.ExecutionUpdateManyMutationInput {
  return {
    status: 'PENDING',
    failureCount: { increment: 1 },
    nextRetryAt: new Date(Date.now() + retryBackoffMs(failureCount)),
    errorMessage: errorMessage ?? null,
    lockedAt: null,
    lockVersion: { increment: 1 },
  };
}

function finalData(
  status: 'SUCCEEDED' | 'FAILED',
  errorMessage?: string,
): Prisma.ExecutionUpdateManyMutationInput {
  return {
    status,
    errorMessage: errorMessage ?? null,
    ...(status === 'FAILED' ? { failureCount: { increment: 1 } } : {}),
    nextRetryAt: null,
    finishedAt: new Date(),
    lockedAt: null,
    lockVersion: { increment: 1 },
  };
}

function pickEvent(
  status: 'SUCCEEDED' | 'FAILED',
  options?: FinishOptions,
): { topic: string; payload: unknown } | undefined {
  return status === 'SUCCEEDED' ? options?.successEvent : options?.failureEvent;
}

function shouldRetryFailure(
  status: 'SUCCEEDED' | 'FAILED',
  options: FinishOptions | undefined,
  current: { failureCount: number; maxAttempts: number },
): boolean {
  if (status !== 'FAILED') return false;
  if (options?.retryable !== true) return false;
  return current.failureCount + 1 < current.maxAttempts;
}

/**
 * Ghi kết quả cuối hoặc đưa về PENDING để retry (ADR-007) + event outbox trong cùng transaction.
 * `lockVersion`/`status` bảo đảm chỉ worker còn sở hữu job mới ghi được (optimistic lock).
 */
export async function finishExecution(
  executionId: string,
  lockVersion: number,
  status: 'SUCCEEDED' | 'FAILED',
  options?: FinishOptions,
): Promise<FinishOutcome> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.execution.findUnique({
      where: { id: executionId },
      select: { failureCount: true, maxAttempts: true },
    });
    if (!current) return 'STALE';

    const shouldRetry = shouldRetryFailure(status, options, current);

    const res = await tx.execution.updateMany({
      where: { id: executionId, status: 'RUNNING', lockVersion },
      data: shouldRetry
        ? retryData(current.failureCount, options?.errorMessage)
        : finalData(status, options?.errorMessage),
    });
    if (res.count !== 1) return 'STALE';

    if (!shouldRetry) {
      const event = pickEvent(status, options);
      if (event) await enqueueEvent(tx, event.topic, event.payload);
    }
    return shouldRetry ? 'RETRIED' : status;
  });
}
