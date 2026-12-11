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

  it('báo đúng path/message cho: trùng stepKey, tự trỏ, nhánh condition trỏ tới bước không tồn tại', () => {
    const parsed = workflowInputSchema.safeParse({
      name: 'Many Errors',
      steps: [
        { stepKey: 'a', type: 'delay', config: { durationMs: 100 }, nextStepKey: 'a' },
        { stepKey: 'a', type: 'delay', config: { durationMs: 100 } },
        {
          stepKey: 'c',
          type: 'condition',
          config: { field: 'x', operator: 'eq', value: 1 },
          onTrueStepKey: 'a',
          onFalseStepKey: 'ghost',
        },
      ],
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => [i.path.join('.'), i.message])).toEqual([
      ['steps.1.stepKey', 'stepKey "a" bị trùng lặp'],
      ['steps.0.nextStepKey', 'Bước "a" không thể tự trỏ vào chính nó'],
      ['steps.2.onFalseStepKey', 'Bước đích "ghost" không tồn tại trong workflow'],
      ['steps.2.stepKey', 'Bước "c" không thể tới được từ bước đầu tiên'],
    ]);
  });

  it('từ chối vòng lặp A → B → A', () => {
    const parsed = workflowInputSchema.safeParse({
      name: 'Cycle',
      steps: [
        { stepKey: 'a', type: 'delay', config: { durationMs: 100 }, nextStepKey: 'b' },
        { stepKey: 'b', type: 'delay', config: { durationMs: 100 }, nextStepKey: 'a' },
      ],
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.message)).toContain(
      'Workflow có vòng lặp: a → b → a',
    );
  });

  it('từ chối bước không thể tới được từ bước đầu tiên', () => {
    const parsed = workflowInputSchema.safeParse({
      name: 'Unreachable',
      steps: [
        { stepKey: 'start', type: 'delay', config: { durationMs: 100 }, nextStepKey: null },
        { stepKey: 'orphan', type: 'delay', config: { durationMs: 100 }, nextStepKey: null },
      ],
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues).toEqual([
      {
        code: 'custom',
        path: ['steps', 1, 'stepKey'],
        message: 'Bước "orphan" không thể tới được từ bước đầu tiên',
      },
    ]);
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
