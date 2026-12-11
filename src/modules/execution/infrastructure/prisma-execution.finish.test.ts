import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../../shared/db/prisma.js';
import { finishExecution } from './prisma-execution.finish.js';

describe('finishExecution — retry policy (ADR-007) + outbox (ADR-008)', () => {
  let userId = '';
  let workflowId = '';
  let outboxStart = 0n;

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `finish-${Date.now()}@example.com`, passwordHash: 'x' },
      select: { id: true },
    });
    userId = user.id;
    const workflow = await prisma.workflow.create({
      data: { userId, name: 'Finish WF' },
      select: { id: true },
    });
    workflowId = workflow.id;
    const last = await prisma.eventOutbox.findFirst({
      orderBy: { id: 'desc' },
      select: { id: true },
    });
    outboxStart = last?.id ?? 0n;
  });

  afterAll(async () => {
    await prisma.eventOutbox.deleteMany({ where: { id: { gt: outboxStart } } });
    await prisma.execution.deleteMany({ where: { workflowId } });
    await prisma.workflow.delete({ where: { id: workflowId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  async function createRunning(failureCount = 0, maxAttempts = 3) {
    const row = await prisma.execution.create({
      data: {
        workflowId,
        workflowVersion: 1,
        triggerType: 'manual',
        status: 'RUNNING',
        concurrencyPolicy: 'ALLOW',
        workflowSnapshot: {},
        failureCount,
        maxAttempts,
      },
      select: { id: true, lockVersion: true },
    });
    return row;
  }

  function failureOptions(retryable: boolean) {
    return {
      errorMessage: 'boom',
      retryable,
      failureEvent: { topic: 'execution.failed', payload: { executionId: 'x' } },
    };
  }

  it('SUCCEEDED: ghi finishedAt và event success vào outbox', async () => {
    const row = await createRunning();
    const outcome = await finishExecution(row.id, row.lockVersion, 'SUCCEEDED', {
      successEvent: { topic: 'execution.succeeded', payload: { executionId: row.id } },
    });

    expect(outcome).toBe('SUCCEEDED');
    const after = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.status).toBe('SUCCEEDED');
    expect(after.finishedAt).not.toBeNull();
    const topics = await prisma.eventOutbox.findMany({
      where: { id: { gt: outboxStart } },
      select: { topic: true },
    });
    expect(topics.map((t) => t.topic)).toContain('execution.succeeded');
  });

  it('lỗi retryable + còn lượt → PENDING, tăng failureCount, set nextRetryAt', async () => {
    const row = await createRunning(0, 3);
    const outcome = await finishExecution(row.id, row.lockVersion, 'FAILED', failureOptions(true));

    expect(outcome).toBe('RETRIED');
    const after = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.status).toBe('PENDING');
    expect(after.failureCount).toBe(1);
    expect(after.nextRetryAt).not.toBeNull();
    expect(after.finishedAt).toBeNull();
    expect(after.lockVersion).toBe(row.lockVersion + 1);
  });

  it('lỗi không retryable → FAILED ngay, tăng failureCount, event failed vào outbox', async () => {
    const row = await createRunning(0, 3);
    const outcome = await finishExecution(row.id, row.lockVersion, 'FAILED', failureOptions(false));

    expect(outcome).toBe('FAILED');
    const after = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.status).toBe('FAILED');
    expect(after.failureCount).toBe(1);
    const failedEvents = await prisma.eventOutbox.count({
      where: { id: { gt: outboxStart }, topic: 'execution.failed' },
    });
    expect(failedEvents).toBeGreaterThanOrEqual(1);
  });

  it('hết lượt (failureCount + 1 = maxAttempts) → FAILED dù lỗi retryable', async () => {
    const row = await createRunning(2, 3);
    const outcome = await finishExecution(row.id, row.lockVersion, 'FAILED', failureOptions(true));

    expect(outcome).toBe('FAILED');
    const after = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.failureCount).toBe(3);
    expect(after.nextRetryAt).toBeNull();
  });

  it('lockVersion cũ → STALE, không ghi gì', async () => {
    const row = await createRunning();
    const outcome = await finishExecution(row.id, row.lockVersion + 99, 'SUCCEEDED');

    expect(outcome).toBe('STALE');
    const after = await prisma.execution.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.status).toBe('RUNNING');
  });
});
