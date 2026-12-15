import { describe, expect, it } from 'vitest';
import { statusColor } from './format';

describe('statusColor', () => {
  it('có badge cho trạng thái SKIPPED', () => {
    expect(statusColor.SKIPPED).toBeDefined();
  });
});
