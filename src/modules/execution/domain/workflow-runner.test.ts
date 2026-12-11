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
  const aborted: string[] = [];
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
    async onStepAborted(id) {
      aborted.push(id);
    },
    async onLog(_level, message) {
      logs.push(message);
    },
  };

  return { hook, logs, started, succeeded, failed, aborted };
}

describe('Execution Domain — WorkflowRunner (Clean Architecture, không cần DB/mạng)', () => {
  it('chạy chuỗi HTTP -> Condition (nhánh false) -> Delay và truyền output giữa các bước', async () => {
    const fakeHttp: RunnerHttpClient = {
      async request() {
        return { status: 201, body: { created: true } };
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

  it('#6: HTTP 4xx/5xx làm bước thất bại (không còn tính SUCCEEDED)', async () => {
    const fakeHttp: RunnerHttpClient = { async request() { return { status: 503, body: 'Service Unavailable' }; } };
    const snapshot: WorkflowSnapshot = {
      workflowId: 'wf-1', name: 'HTTP 503', version: 1,
      steps: [{ stepKey: 'call_api', type: 'http', config: { method: 'GET', url: 'https://flaky.example.com' }, nextStepKey: null }],
    };
    const tracker = createMemoryHook();
    const result = await new WorkflowRunner(fakeHttp, { async sleep() {} }).run(snapshot, tracker.hook);
    expect(result.succeeded).toBe(false);
    expect(result.errorMessage).toContain('HTTP 503');
    expect(result.retryable).toBe(true); // 5xx retryable (ADR-007)
    expect(tracker.failed).toEqual(['call_api']);
    expect(tracker.succeeded).toEqual([]);
  });

  it('trả về failed khi nextStepKey trỏ tới bước không có trong snapshot', async () => {
    const runner = new WorkflowRunner({ async request() { return { status: 200, body: null }; } }, { async sleep() {} });
    const tracker = createMemoryHook();
    const result = await runner.run(
      {
        workflowId: 'wf-1',
        name: 'Broken',
        version: 1,
        steps: [{ stepKey: 'a', type: 'delay', config: { durationMs: 1 }, nextStepKey: 'ghost' }],
      },
      tracker.hook,
    );

    expect(result.succeeded).toBe(false);
    expect(result.errorMessage).toBe('Không tìm thấy bước tiếp theo "ghost" trong snapshot.');
    expect(tracker.succeeded).toEqual(['a']);
    expect(tracker.logs.at(-1)).toBe(result.errorMessage);
  });

  it('dừng với failed khi vượt MAX_STEPS_PER_RUN (vòng lặp a → b → a)', async () => {
    const runner = new WorkflowRunner({ async request() { return { status: 200, body: null }; } }, { async sleep() {} });
    const tracker = createMemoryHook();
    const result = await runner.run(
      {
        workflowId: 'wf-1',
        name: 'Loop',
        version: 1,
        steps: [
          { stepKey: 'a', type: 'delay', config: { durationMs: 1 }, nextStepKey: 'b' },
          { stepKey: 'b', type: 'delay', config: { durationMs: 1 }, nextStepKey: 'a' },
        ],
      },
      tracker.hook,
    );

    expect(result.succeeded).toBe(false);
    expect(result.errorMessage).toContain('Vượt quá giới hạn 100 bước');
    expect(tracker.started).toHaveLength(100);
  });

  it('ghi log theo đúng thứ tự cho từng loại bước', async () => {
    const runner = new WorkflowRunner(
      { async request() { return { status: 200, body: {} }; } },
      { async sleep() {} },
    );
    const tracker = createMemoryHook();
    await runner.run(
      {
        workflowId: 'wf-1',
        name: 'Logs',
        version: 1,
        steps: [
          { stepKey: 'h', type: 'http', config: { method: 'GET', url: 'https://x.test' }, nextStepKey: 'c' },
          {
            stepKey: 'c',
            type: 'condition',
            config: { field: 'steps.h.status', operator: 'eq', value: 200 },
            onTrueStepKey: 'd',
            onFalseStepKey: null,
          },
          { stepKey: 'd', type: 'delay', config: { durationMs: 5 }, nextStepKey: null },
        ],
      },
      tracker.hook,
    );

    expect(tracker.logs).toEqual([
      'Bắt đầu bước "h" (http)',
      'HTTP 200 từ https://x.test',
      'Bắt đầu bước "c" (condition)',
      'Condition "steps.h.status" → true',
      'Bắt đầu bước "d" (delay)',
      'Đã chờ 5ms',
    ]);
  });

  it('chỉ cho phép retry Execution ở trạng thái FAILED', () => {
    expect(canRetryExecution('FAILED')).toBe(true);
    expect(canRetryExecution('SUCCEEDED')).toBe(false);
    expect(canRetryExecution('RUNNING')).toBe(false);
    expect(canRetryExecution('PENDING')).toBe(false);
    expect(canRetryExecution('CANCELLED')).toBe(false);
  });

  describe('Cooperative cancellation (ADR-003 §3.3)', () => {
    const noHttp: RunnerHttpClient = {
      async request() {
        throw new Error('không được gọi');
      },
    };
    const twoDelays: WorkflowSnapshot = {
      workflowId: 'wf-abort',
      name: 'Abort',
      version: 1,
      steps: [
        { stepKey: 'long', type: 'delay', config: { durationMs: 60_000 }, nextStepKey: 'after' },
        { stepKey: 'after', type: 'delay', config: { durationMs: 100 }, nextStepKey: null },
      ],
    };

    it('signal abort giữa bước delay → dừng ngay, đóng bước đang chạy, không chạy bước sau', async () => {
      const controller = new AbortController();
      // Clock giả: sleep chỉ kết thúc khi bị abort (mô phỏng delay 60s bị cắt ngang)
      const clock: RunnerClock = {
        sleep: (_ms, signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
            controller.abort();
          }),
      };
      const { hook, started, failed, aborted, logs } = createMemoryHook();

      const result = await new WorkflowRunner(noHttp, clock).run(twoDelays, hook, controller.signal);

      expect(result).toMatchObject({ succeeded: false, aborted: true });
      expect(started).toEqual(['long']);
      expect(aborted).toEqual(['step-1']);
      expect(failed).toEqual([]);
      expect(logs).toEqual(['Bắt đầu bước "long" (delay)']);
    });
    it('signal đã abort trước khi chạy → không bắt đầu bước nào', async () => {
      const controller = new AbortController();
      controller.abort();
      const clock: RunnerClock = { async sleep() {} };
      const { hook, started } = createMemoryHook();
      const result = await new WorkflowRunner(noHttp, clock).run(twoDelays, hook, controller.signal);
      expect(result).toMatchObject({ succeeded: false, aborted: true });
      expect(started).toEqual([]);
    });
    it('abort kèm lý do dạng chuỗi (ADR-004: worker shutdown) → dùng lý do đó làm thông báo', async () => {
      const controller = new AbortController();
      const clock: RunnerClock = {
        sleep: (_ms, signal) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
            controller.abort('Worker shutdown');
          }),
      };
      const { hook, aborted } = createMemoryHook();

      const result = await new WorkflowRunner(noHttp, clock).run(twoDelays, hook, controller.signal);

      expect(result).toMatchObject({ aborted: true, errorMessage: 'Worker shutdown' });
      expect(aborted).toEqual(['step-1']);
    });
  });
});
