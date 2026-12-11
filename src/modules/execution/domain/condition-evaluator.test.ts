import { describe, expect, it } from 'vitest';
import { evaluateCondition } from './condition-evaluator.js';

const ctx = { steps: { http: { status: 200, body: { msg: 'hello world' } } } };

describe('Condition Evaluator', () => {
  it.each([
    ['eq khớp', { field: 'steps.http.status', operator: 'eq', value: 200 }, true],
    ['eq khác kiểu (không ép kiểu)', { field: 'steps.http.status', operator: 'eq', value: '200' }, false],
    ['neq', { field: 'steps.http.status', operator: 'neq', value: 500 }, true],
    ['gt', { field: 'steps.http.status', operator: 'gt', value: 199 }, true],
    ['gt bằng nhau', { field: 'steps.http.status', operator: 'gt', value: 200 }, false],
    ['gt với chuỗi → false', { field: 'steps.http.body.msg', operator: 'gt', value: 1 }, false],
    ['lt', { field: 'steps.http.status', operator: 'lt', value: 201 }, true],
    ['lt với expected là chuỗi → false', { field: 'steps.http.status', operator: 'lt', value: '300' }, false],
    ['contains', { field: 'steps.http.body.msg', operator: 'contains', value: 'world' }, true],
    ['contains với số → false', { field: 'steps.http.status', operator: 'contains', value: '20' }, false],
    ['field không tồn tại + neq', { field: 'steps.missing.x', operator: 'neq', value: 1 }, true],
  ] as const)('%s', (_name, config, expected) => {
    expect(evaluateCondition(config, ctx)).toBe(expected);
  });

  it('đường dẫn đi qua giá trị không phải object → undefined (eq false, neq true)', () => {
    expect(
      evaluateCondition({ field: 'steps.http.status.deep', operator: 'eq', value: 200 }, ctx),
    ).toBe(false);
    expect(
      evaluateCondition({ field: 'steps.http.status.deep', operator: 'neq', value: 200 }, ctx),
    ).toBe(true);
  });
});
