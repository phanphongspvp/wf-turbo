import { describe, expect, it } from 'vitest';
import type { ExecutionRecord } from '../domain/execution-types.js';
import type { ExecutionRepository, WorkflowDefinition, WorkflowDefinitionProvider } from './ports.js';
import { ScheduledExecutionUseCase } from './scheduled-execution.use-case.js';

const execution: ExecutionRecord = {
  id: 'exec-1',
  workflowId: 'wf-1',
  workflowVersion: 1,
  triggerType: 'schedule',
  status: 'PENDING',
  workflowSnapshot: { workflowId: 'wf-1', name: 'WF', version: 1, steps: [] },
  concurrencyPolicy: 'FORBID',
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

const activeWorkflow: WorkflowDefinition = {
  id: 'wf-1',
  userId: 'user-1',
  name: 'WF',
  version: 1,
  isActive: true,
  concurrencyPolicy: 'FORBID',
  steps: [],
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
    createScheduledPending: unused,
    createScheduledSkipped: unused,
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
    ...overrides,
  };
}

function providerFor(workflow: WorkflowDefinition): WorkflowDefinitionProvider {
  return {
    getDefinition: async () => workflow,
    assertOwnership: async () => undefined,
    listIdsByUser: async () => [],
  };
}

describe('ScheduledExecutionUseCase — G6', () => {
  const scheduledAt = new Date('2026-12-15T10:00:00.000Z');

  it('createExecution trả đủ 4 outcome và truyền scheduleId/scheduledAt', async () => {
    let received: unknown = null;
    const created = await new ScheduledExecutionUseCase(
      fakeRepo({
        createScheduledPending: async (params) => {
          received = params;
          return { outcome: 'CREATED', execution };
        },
      }),
      providerFor(activeWorkflow),
    ).createExecution({ workflowId: 'wf-1', scheduleId: 'sched-1', scheduledAt });
    expect(created).toBe('CREATED');
    expect(received).toMatchObject({
      workflowId: 'wf-1',
      scheduleId: 'sched-1',
      scheduledAt,
      concurrencyPolicy: 'FORBID',
    });

    const duplicate = await new ScheduledExecutionUseCase(
      fakeRepo({ createScheduledPending: async () => ({ outcome: 'DUPLICATE_SLOT' }) }),
      providerFor(activeWorkflow),
    ).createExecution({ workflowId: 'wf-1', scheduleId: 'sched-1', scheduledAt });
    expect(duplicate).toBe('DUPLICATE_SLOT');

    const forbidden = await new ScheduledExecutionUseCase(
      fakeRepo({ createScheduledPending: async () => ({ outcome: 'FORBIDDEN_BY_POLICY' }) }),
      providerFor(activeWorkflow),
    ).createExecution({ workflowId: 'wf-1', scheduleId: 'sched-1', scheduledAt });
    expect(forbidden).toBe('FORBIDDEN_BY_POLICY');

    const inactive = await new ScheduledExecutionUseCase(
      fakeRepo(),
      providerFor({ ...activeWorkflow, isActive: false }),
    ).createExecution({ workflowId: 'wf-1', scheduleId: 'sched-1', scheduledAt });
    expect(inactive).toBe('WORKFLOW_INACTIVE');
  });

  it('recordSkipped ghi lý do và xử lý inactive/duplicate', async () => {
    let received: unknown = null;
    const created = await new ScheduledExecutionUseCase(
      fakeRepo({
        createScheduledSkipped: async (params) => {
          received = params;
          return { outcome: 'CREATED', execution: { ...execution, status: 'SKIPPED' } };
        },
      }),
      providerFor(activeWorkflow),
    ).recordSkipped({
      workflowId: 'wf-1',
      scheduleId: 'sched-1',
      scheduledAt,
      reason: 'Bỏ qua lần hẹn',
    });
    expect(created).toBe('CREATED');
    expect(received).toMatchObject({
      reason: 'Bỏ qua lần hẹn',
      scheduledAt,
      scheduleId: 'sched-1',
      workflowSnapshot: { workflowId: 'wf-1' },
    });

    const duplicate = await new ScheduledExecutionUseCase(
      fakeRepo({ createScheduledSkipped: async () => ({ outcome: 'DUPLICATE_SLOT' }) }),
      providerFor(activeWorkflow),
    ).recordSkipped({
      workflowId: 'wf-1',
      scheduleId: 'sched-1',
      scheduledAt,
      reason: 'x',
    });
    expect(duplicate).toBe('DUPLICATE_SLOT');

    const inactive = await new ScheduledExecutionUseCase(
      fakeRepo(),
      providerFor({ ...activeWorkflow, isActive: false }),
    ).recordSkipped({
      workflowId: 'wf-1',
      scheduleId: 'sched-1',
      scheduledAt,
      reason: 'x',
    });
    expect(inactive).toBe('WORKFLOW_INACTIVE');
  });
});
