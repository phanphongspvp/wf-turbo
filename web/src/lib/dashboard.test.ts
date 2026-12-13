import { describe, expect, it } from 'vitest';
import { summarize } from './dashboard';
import type { ExecutionStatus, ExecutionSummary } from '../api/types';

const now = new Date('2026-12-13T12:00:00Z');

function execution(id: string, status: ExecutionStatus, createdAt: string): ExecutionSummary {
  return {
    id,
    workflowId: 'wf',
    workflowName: 'WF',
    workflowVersion: 1,
    triggerType: 'manual',
    status,
    concurrencyPolicy: 'FORBID',
    attempts: 1,
    failureCount: 0,
    nextRetryAt: null,
    startedAt: createdAt,
    finishedAt: null,
    errorMessage: null,
    createdAt,
  };
}

const rows = [
  execution('1', 'RUNNING', '2026-12-13T11:00:00Z'),
  execution('2', 'FAILED', '2026-12-13T10:00:00Z'),
  execution('3', 'SUCCEEDED', '2026-12-12T20:00:00Z'),
  execution('4', 'FAILED', '2026-12-11T10:00:00Z'),
  execution('5', 'PENDING', '2026-12-13T09:00:00Z'),
];

describe('summarize', () => {
  it('đếm active, 24h và failed 24h', () => {
    const result = summarize(rows, now);
    expect(result.active).toBe(2);
    expect(result.last24h).toBe(4);
    expect(result.failed24h).toBe(1);
  });

  it('recent giữ thứ tự và tối đa 20', () => {
    const many = Array.from({ length: 25 }, (_, index) =>
      execution(String(index), 'SUCCEEDED', '2026-12-13T11:00:00Z'),
    );
    expect(summarize(many, now).recent).toHaveLength(20);
    expect(summarize(rows, now).recent[0]?.id).toBe('1');
  });

  it('danh sách rỗng trả 0', () => {
    expect(summarize([], now)).toEqual({ active: 0, last24h: 0, failed24h: 0, recent: [] });
  });
});
