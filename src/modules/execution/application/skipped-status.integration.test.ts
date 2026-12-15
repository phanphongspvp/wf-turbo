import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../../shared/db/prisma.js';
import { workflowService } from '../../workflow/index.js';
import { WorkflowRunner } from '../domain/workflow-runner.js';
import { FetchHttpClient, SystemClock } from '../infrastructure/fetch-http-client.js';
import { PostgresJobQueue } from '../infrastructure/postgres-job-queue.js';
import { PrismaExecutionRepository } from '../infrastructure/prisma-execution.repository.js';
import { ExecutionUseCases } from './execution.use-cases.js';

describe('AC13 — SKIPPED là trạng thái kết thúc', () => {
  const repo = new PrismaExecutionRepository();
  const queue = new PostgresJobQueue(30_000);
  const useCases = new ExecutionUseCases(
    repo,
    queue,
    workflowService,
    new WorkflowRunner(new FetchHttpClient(), new SystemClock()),
  );
  let userId = '';
  let workflowId = '';
  let skippedId = '';

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `skipped-${Date.now()}@example.com`, passwordHash: 'x' },
    });
    userId = user.id;
    const wf = await prisma.workflow.create({ data: { userId, name: 'Skipped WF' } });
    workflowId = wf.id;
    const skipped = await prisma.execution.create({
      data: {
        workflowId,
        workflowVersion: 1,
        workflowSnapshot: { workflowId, name: 'Skipped WF', version: 1, steps: [] },
        triggerType: 'schedule',
        concurrencyPolicy: 'ALLOW',
        status: 'SKIPPED',
        errorMessage: 'Bỏ qua lần hẹn',
      },
    });
    skippedId = skipped.id;
  });

  afterAll(async () => {
    await prisma.execution.deleteMany({ where: { workflowId } });
    await prisma.workflow.delete({ where: { id: workflowId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('worker không nhặt execution SKIPPED', async () => {
    const claimed = await queue.claimNextPendingJob();
    expect(claimed?.id ?? null).not.toBe(skippedId);
  });

  it('retry execution SKIPPED → 409 EXECUTION_NOT_RETRYABLE', async () => {
    await expect(
      useCases.retryExecution({ executionId: skippedId, userId }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'EXECUTION_NOT_RETRYABLE' });
  });
});
