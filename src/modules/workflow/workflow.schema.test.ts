import { describe, expect, it } from 'vitest';
import { workflowInputSchema } from './workflow.schema.js';

describe('Workflow Zod Schema (Hybrid SQL + JSONB validation)', () => {
  it('chấp nhận workflow hợp lệ với 3 loại node', () => {
    const parsed = workflowInputSchema.safeParse({
      name: 'Website Monitor',
      steps: [
        {
          stepKey: 'fetch',
          type: 'http',
          config: { method: 'GET', url: 'https://example.com' },
          nextStepKey: 'check',
        },
        {
          stepKey: 'check',
          type: 'condition',
          config: { field: 'steps.fetch.status', operator: 'eq', value: 200 },
          onTrueStepKey: null,
          onFalseStepKey: 'wait',
        },
        {
          stepKey: 'wait',
          type: 'delay',
          config: { durationMs: 1000 },
          nextStepKey: null,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('từ chối trường lạ trong config (chống dữ liệu rác trong JSONB)', () => {
    const parsed = workflowInputSchema.safeParse({
      name: 'Invalid Config',
      steps: [
        {
          stepKey: 'fetch',
          type: 'http',
          config: { method: 'GET', url: 'https://example.com', junkField: 123 },
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });

  it('từ chối step trỏ tới nextStepKey không tồn tại', () => {
    const parsed = workflowInputSchema.safeParse({
      name: 'Broken Graph',
      steps: [
        {
          stepKey: 'fetch',
          type: 'http',
          config: { method: 'GET', url: 'https://example.com' },
          nextStepKey: 'missing_step',
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });
});
