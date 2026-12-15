import { describe, expect, it } from 'vitest';
import { toExecutionRecordFromRaw, type RawExecutionRow } from './execution.mapper.js';

const row: RawExecutionRow = {
  id: 'exec-1',
  workflow_id: 'wf-1',
  workflow_version: 1,
  trigger_type: 'manual',
  status: 'RUNNING',
  workflow_snapshot: { workflowId: 'wf-1', name: 'WF', version: 1, steps: [] },
  concurrency_policy: 'ALLOW',
  attempts: 1,
  failure_count: 0,
  max_attempts: 3,
  next_retry_at: null,
  lock_version: 2,
  started_at: null,
  finished_at: null,
  error_message: null,
  created_at: new Date('2026-01-01T00:00:00Z'),
};

describe('execution mapper', () => {
  it('map raw row snake_case → ExecutionRecord với enum đã validate', () => {
    const record = toExecutionRecordFromRaw(row);
    expect(record).toMatchObject({
      id: 'exec-1',
      workflowId: 'wf-1',
      triggerType: 'manual',
      status: 'RUNNING',
      concurrencyPolicy: 'ALLOW',
      attempts: 1,
      maxAttempts: 3,
      lockVersion: 2,
    });
    expect(record.workflowSnapshot.steps).toEqual([]);
  });

  it('đọc được trạng thái kết thúc SKIPPED từ DB', () => {
    const record = toExecutionRecordFromRaw({ ...row, status: 'SKIPPED' });
    expect(record.status).toBe('SKIPPED');
  });

  it('dữ liệu trạng thái hỏng → ném lỗi thay vì ép kiểu im lặng', () => {
    expect(() => toExecutionRecordFromRaw({ ...row, status: 'BROKEN' })).toThrow();
  });

  it('snapshot không đúng cấu trúc → ném lỗi', () => {
    expect(() =>
      toExecutionRecordFromRaw({ ...row, workflow_snapshot: { not: 'a snapshot' } }),
    ).toThrow();
  });
});
