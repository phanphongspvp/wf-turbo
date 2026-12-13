import { describe, expect, it } from 'vitest';
import { canCancel, canRetry } from './execution-actions';

describe('execution actions', () => {
  it('chỉ retry FAILED', () => {
    expect(canRetry('FAILED')).toBe(true);
    expect(canRetry('RUNNING')).toBe(false);
  });

  it('chỉ cancel PENDING/RUNNING', () => {
    expect(canCancel('PENDING')).toBe(true);
    expect(canCancel('RUNNING')).toBe(true);
    expect(canCancel('FAILED')).toBe(false);
  });
});
