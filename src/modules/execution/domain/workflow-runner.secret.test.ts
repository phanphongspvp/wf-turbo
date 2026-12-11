import { describe, expect, it } from 'vitest';
import type { WorkflowSnapshot } from './execution-types.js';
import {
  WorkflowRunner,
  type RunnerHttpClient,
  type RunnerSecretResolver,
  type StepExecutionHook,
} from './workflow-runner.js';

function memoryHook(): StepExecutionHook {
  let seq = 0;
  return {
    async onStepStart() {
      seq += 1;
      return `step-${seq}`;
    },
    async onStepSuccess() {},
    async onStepFailure() {},
    async onStepAborted() {},
    async onLog() {},
  };
}

function snapshot(): WorkflowSnapshot {
  return {
    workflowId: 'wf-1',
    userId: 'user-1',
    name: 'Secret WF',
    version: 1,
    steps: [
      {
        stepKey: 'call',
        type: 'http',
        config: {
          method: 'GET',
          url: 'https://example.com',
          headers: { Authorization: 'Bearer ${secret:api_token}' },
        },
        nextStepKey: null,
      },
    ],
  };
}

describe('WorkflowRunner — resolve secret trong header (ADR-006)', () => {
  it('thay ${secret:<name>} bằng giá trị lúc chạy, snapshot chỉ giữ tham chiếu', async () => {
    let received: Record<string, string> | undefined;
    const http: RunnerHttpClient = {
      async request(input) {
        received = input.headers;
        return { status: 200, body: {} };
      },
    };
    const resolver: RunnerSecretResolver = {
      async resolve(userId, name) {
        return userId === 'user-1' && name === 'api_token' ? 'plain-secret' : 'wrong';
      },
    };

    const result = await new WorkflowRunner(http, { async sleep() {} }, resolver).run(
      snapshot(),
      memoryHook(),
    );

    expect(result.succeeded).toBe(true);
    expect(received?.Authorization).toBe('Bearer plain-secret');
  });

  it('có tham chiếu nhưng thiếu resolver → bước thất bại (không gửi literal)', async () => {
    const http: RunnerHttpClient = {
      async request() {
        return { status: 200, body: {} };
      },
    };
    const result = await new WorkflowRunner(http, { async sleep() {} }).run(
      snapshot(),
      memoryHook(),
    );

    expect(result.succeeded).toBe(false);
    expect(result.retryable).toBe(false); // lỗi cấu hình secret, không retry
    expect(result.errorMessage).toContain('secret');
  });
});
