import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../../shared/errors/app-error.js';
import type { ExecutionRecord } from '../domain/execution-types.js';
import { WorkflowRunner } from '../domain/workflow-runner.js';
import { ExecutionUseCases } from './execution.use-cases.js';
import type { ExecutionRepository, JobQueue, WorkflowDefinitionProvider } from './ports.js';

const execution: ExecutionRecord = {
  id: 'exec-1',
  workflowId: 'wf-1',
  workflowVersion: 1,
  triggerType: 'manual',
  status: 'PENDING',
  workflowSnapshot: { workflowId: 'wf-1', name: 'WF', version: 1, steps: [] },
  concurrencyPolicy: 'ALLOW',
  attempts: 0,
  failureCount: 0,
  maxAttempts: 3,
  nextRetryAt: null,
  lockVersion: 0,
  startedAt: null,
  finishedAt: null,
  errorMessage: null,
  createdAt: new Date(),
};

function fakeRepo(overrides: Partial<ExecutionRepository> = {}): ExecutionRepository {
  const unused = async (): Promise<never> => {
    throw new Error('không dùng trong test');
  };
  return {
    findById: async () => null,
    findByIdWithSteps: async () => null,
    findByIdempotencyKey: async () => null,
    createPending: unused,
    replaceActiveAndCreatePending: unused,
    cancel: async () => null,
    listByWorkflow: unused,
    listByUser: unused,
    listLogs: unused,
    markFinished: async () => 'STALE',
    cancelActiveByWorkflow: async () => 0,
    heartbeat: async () => true,
    createStepRecord: unused,
    completeStepRecord: unused,
    failStepRecord: unused,
    abortStepRecord: unused,
    appendLog: unused,
    createScheduledPending: unused,
    createScheduledSkipped: unused,
    ...overrides,
  };
}

function fakeQueue(overrides: Partial<JobQueue> = {}): JobQueue {
  return {
    leaseMs: 30_000,
    claimNextPendingJob: async () => null,
    reapExpiredLeases: async () => [],
    release: async () => false,
    ...overrides,
  };
}

const provider: WorkflowDefinitionProvider = {
  getDefinition: async () => {
    throw new NotFoundError('Không tìm thấy Workflow.');
  },
  assertOwnership: async () => {
    throw new NotFoundError('Không tìm thấy Workflow.');
  },
  listIdsByUser: async () => [],
};

const runner = new WorkflowRunner(
  { request: async () => ({ status: 200, body: null }) },
  { sleep: async () => undefined },
);

afterEach(() => {
  vi.useRealTimers();
});

describe('ExecutionUseCases', () => {
  it('#11: kiểm tra quyền sở hữu workflow TRƯỚC khi tra Idempotency-Key', async () => {
    let idempotencyLookups = 0;
    const repo = fakeRepo({
      findByIdempotencyKey: async () => {
        idempotencyLookups += 1;
        return execution;
      },
    });
    const useCases = new ExecutionUseCases(repo, fakeQueue(), provider, runner);

    await expect(
      useCases.startExecution({
        workflowId: 'wf-1',
        userId: 'stranger',
        triggerType: 'manual',
        idempotencyKey: 'key-1',
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(idempotencyLookups).toBe(0);
  });

  it('retry execution SKIPPED → ConflictError 409', async () => {
    const skipped: ExecutionRecord = { ...execution, status: 'SKIPPED' };
    const repo = fakeRepo({ findById: async () => skipped });
    const provider: WorkflowDefinitionProvider = {
      getDefinition: async () => ({
        id: 'wf-1',
        userId: 'user-1',
        name: 'WF',
        version: 1,
        isActive: true,
        concurrencyPolicy: 'ALLOW',
        steps: [],
      }),
      assertOwnership: async () => undefined,
      listIdsByUser: async () => [],
    };
    const useCases = new ExecutionUseCases(repo, fakeQueue(), provider, runner);

    await expect(
      useCases.retryExecution({ executionId: 'exec-1', userId: 'user-1' }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'EXECUTION_NOT_RETRYABLE' });
  });

  it('#26: reaper chỉ chạy mỗi lease/2, không chạy mỗi vòng poll', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

    let reaps = 0;
    const queue = fakeQueue({
      leaseMs: 1_000,
      reapExpiredLeases: async () => {
        reaps += 1;
        return [];
      },
    });
    const useCases = new ExecutionUseCases(fakeRepo(), queue, provider, runner);

    await useCases.processNextJob();
    await useCases.processNextJob();
    expect(reaps).toBe(1);

    vi.setSystemTime(new Date(Date.now() + 500));
    await useCases.processNextJob();
    expect(reaps).toBe(2);
  });
});
