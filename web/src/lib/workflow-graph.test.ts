import { describe, expect, it } from 'vitest';
import { validateWorkflowGraph, type GraphStep } from './workflow-graph';

const http = (key: string, next: string | null): GraphStep => ({
  stepKey: key,
  type: 'http',
  nextStepKey: next,
});

describe('validateWorkflowGraph', () => {
  it('chuỗi hợp lệ → không lỗi', () => {
    expect(validateWorkflowGraph([http('a', 'b'), http('b', null)])).toEqual([]);
  });

  it('stepKey trùng → báo lỗi', () => {
    const issues = validateWorkflowGraph([http('a', 'b'), http('b', null), http('a', null)]);
    expect(issues.some((issue) => issue.message.includes('trùng lặp'))).toBe(true);
  });

  it('đích không tồn tại → báo lỗi', () => {
    const issues = validateWorkflowGraph([http('a', 'missing')]);
    expect(issues.some((issue) => issue.message.includes('không tồn tại'))).toBe(true);
  });

  it('self-loop → báo lỗi', () => {
    const issues = validateWorkflowGraph([http('a', 'a')]);
    expect(issues.some((issue) => issue.message.includes('chính nó'))).toBe(true);
  });

  it('chu trình A → B → A → báo lỗi', () => {
    const issues = validateWorkflowGraph([http('a', 'b'), http('b', 'a')]);
    expect(issues.some((issue) => issue.message.includes('vòng lặp'))).toBe(true);
  });

  it('bước không tới được từ bước đầu → báo lỗi', () => {
    const issues = validateWorkflowGraph([http('a', null), http('b', null)]);
    expect(issues.some((issue) => issue.message.includes('không thể tới được'))).toBe(true);
  });

  it('condition có 2 nhánh hợp lệ', () => {
    const steps: GraphStep[] = [
      { stepKey: 'check', type: 'condition', onTrueStepKey: 'ok', onFalseStepKey: 'fail' },
      http('ok', null),
      http('fail', null),
    ];
    expect(validateWorkflowGraph(steps)).toEqual([]);
  });
});
