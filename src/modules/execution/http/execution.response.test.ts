import { describe, expect, it } from 'vitest';
import type { ExecutionRecord } from '../domain/execution-types.js';
import { toExecutionDetail, toExecutionSummary } from './execution.response.js';

const record: ExecutionRecord = {
  id: 'exec-1',
  workflowId: 'wf-1',
  workflowVersion: 2,
  triggerType: 'manual',
  status: 'SUCCEEDED',
  workflowSnapshot: { workflowId: 'wf-1', name: 'WF', version: 2, steps: [] },
  concurrencyPolicy: 'ALLOW',
  attempts: 1,
  failureCount: 0,
  maxAttempts: 3,
  nextRetryAt: null,
  lockVersion: 7,
  startedAt: new Date('2026-01-01T00:00:00Z'),
  finishedAt: new Date('2026-01-01T00:00:01Z'),
  errorMessage: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

describe('execution response mapper', () => {
  it('không lộ trường nội bộ (lockVersion, maxAttempts, workflowSnapshot)', () => {
    const summary = toExecutionSummary(record);
    expect(summary).not.toHaveProperty('lockVersion');
    expect(summary).not.toHaveProperty('maxAttempts');
    expect(summary).not.toHaveProperty('workflowSnapshot');
    expect(summary.attempts).toBe(1);
    expect(summary.workflowName).toBe('WF');
  });

  it('che value của header trong step.input, giữ tên header để debug', () => {
    const detail = toExecutionDetail({
      ...record,
      steps: [
        {
          id: 'step-1',
          stepKey: 'call_api',
          stepType: 'http',
          attempt: 1,
          status: 'SUCCEEDED',
          input: {
            method: 'GET',
            url: 'https://example.com',
            headers: { Authorization: 'Bearer super-secret', 'X-Api-Key': 'abc123' },
          },
          output: { status: 200 },
          errorMessage: null,
          startedAt: new Date(),
          finishedAt: new Date(),
        },
      ],
    });

    expect(detail.steps[0]?.input).toEqual({
      method: 'GET',
      url: 'https://example.com',
      headers: { Authorization: '[REDACTED]', 'X-Api-Key': '[REDACTED]' },
    });
  });
});
