import { describe, expect, it } from 'vitest';
import { canCancelExecution, canRetryExecution } from './execution-state.js';
import type { ExecutionStatus } from './execution-types.js';

describe('execution state rules', () => {
  it('SKIPPED là trạng thái kết thúc: không retry, không cancel', () => {
    const status: ExecutionStatus = 'SKIPPED';
    expect(canRetryExecution(status)).toBe(false);
    expect(canCancelExecution(status)).toBe(false);
  });

  it('chỉ FAILED mới retry được', () => {
    expect(canRetryExecution('FAILED')).toBe(true);
    expect(canRetryExecution('SUCCEEDED')).toBe(false);
    expect(canRetryExecution('CANCELLED')).toBe(false);
  });
});
