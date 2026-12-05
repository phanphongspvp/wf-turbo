import { describe, expect, it } from 'vitest';
import { canRetryExecution } from './execution-state.js';
import type { WorkflowSnapshot } from './execution-types.js';
import {
  WorkflowRunner,
  type RunnerClock,
  type RunnerHttpClient,
  type StepExecutionHook,
} from './workflow-runner.js';

function createMemoryHook() {
  const logs: string[] = [];
  const started: string[] = [];
  const succeeded: string[] = [];
  const failed: string[] = [];
  let seq = 0;

  const hook: StepExecutionHook = {
    async onStepStart(step) {
      started.push(step.stepKey);
      return `step-${++seq}`;
    },
    async onStepSuccess(_id, step) {
      succeeded.push(step.stepKey);
    },
    async onStepFailure(_id, step) {
      failed.push(step.stepKey);
    },
    async onLog(_level, message) {
      logs.push(message);
    },
  };

  return { hook, logs, started, succeeded, failed };
}

describe('Execution Domain — WorkflowRunner (Clean Architecture, không cần DB/mạng)', () => {
  it('chạy chuỗi HTTP -> Condition (nhánh false) -> Delay và truyền output giữa các bước', async () => {
    const fakeHttp: RunnerHttpClient = {
      async request() {
        return { status: 503, body: 'Service Unavailable' };
      },
    };
    const slept: number[] = [];
    const fakeClock: RunnerClock = {
      async sleep(ms) {
        slept.push(ms);
      },
    };

    const snapshot: WorkflowSnapshot = {
      workflowId: 'wf-1',
      name: 'Check Website',
      version: 1,
      steps: [
        {
          stepKey: 'check_http',
          type: 'http',
          config: { method: 'GET', url: 'https://example.com', timeoutMs: 2000 },
          nextStepKey: 'is_ok',
        },
        {
          stepKey: 'is_ok',
          type: 'condition',
          config: { field: 'steps.check_http.status', operator: 'eq', value: 200 },
          onTrueStepKey: null,
          onFalseStepKey: 'wait_retry',
        },
        {
          stepKey: 'wait_retry',
          type: 'delay',
          config: { durationMs: 1500 },
          nextStepKey: null,
        },
      ],
    };

    const runner = new WorkflowRunner(fakeHttp, fakeClock);
    const tracker = createMemoryHook();
    const result = await runner.run(snapshot, tracker.hook);

    expect(result.succeeded).toBe(true);
    expect(tracker.succeeded).toEqual(['check_http', 'is_ok', 'wait_retry']);
    expect(slept).toEqual([1500]);
  });

  it('rẽ nhánh đúng khi HTTP trả 200 và bỏ qua bước delay', async () => {
    const fakeHttp: RunnerHttpClient = {
      async request() {
        return { status: 200, body: { ok: true } };
      },
    };
    const fakeClock: RunnerClock = {
      async sleep() {
        throw new Error('Không được chạy bước delay');
      },
    };

    const snapshot: WorkflowSnapshot = {
      workflowId: 'wf-1',
      name: 'Check Website',
      version: 1,
      steps: [
        {
          stepKey: 'check_http',
          type: 'http',
          config: { method: 'GET', url: 'https://example.com' },
          nextStepKey: 'is_ok',
        },
        {
          stepKey: 'is_ok',
          type: 'condition',
          config: { field: 'steps.check_http.status', operator: 'eq', value: 200 },
          onTrueStepKey: null,
          onFalseStepKey: 'wait_retry',
        },
        {
          stepKey: 'wait_retry',
          type: 'delay',
          config: { durationMs: 1500 },
          nextStepKey: null,
        },
      ],
    };

    const runner = new WorkflowRunner(fakeHttp, fakeClock);
    const tracker = createMemoryHook();
    const result = await runner.run(snapshot, tracker.hook);

    expect(result.succeeded).toBe(true);
    expect(tracker.succeeded).toEqual(['check_http', 'is_ok']);
  });

  it('trả về failed khi HTTP step gặp lỗi mạng', async () => {
    const fakeHttp: RunnerHttpClient = {
      async request() {
        throw new Error('ECONNREFUSED');
      },
    };
    const fakeClock: RunnerClock = { async sleep() {} };

    const snapshot: WorkflowSnapshot = {
      workflowId: 'wf-1',
      name: 'Failing WF',
      version: 1,
      steps: [
        {
          stepKey: 'call_api',
          type: 'http',
          config: { method: 'GET', url: 'https://down.example.com' },
          nextStepKey: null,
        },
      ],
    };

    const runner = new WorkflowRunner(fakeHttp, fakeClock);
    const tracker = createMemoryHook();
    const result = await runner.run(snapshot, tracker.hook);

    expect(result.succeeded).toBe(false);
    expect(result.errorMessage).toContain('ECONNREFUSED');
    expect(tracker.failed).toEqual(['call_api']);
  });

  it('chỉ cho phép retry Execution ở trạng thái FAILED', () => {
    expect(canRetryExecution('FAILED')).toBe(true);
    expect(canRetryExecution('SUCCEEDED')).toBe(false);
    expect(canRetryExecution('RUNNING')).toBe(false);
    expect(canRetryExecution('PENDING')).toBe(false);
    expect(canRetryExecution('CANCELLED')).toBe(false);
  });
});
