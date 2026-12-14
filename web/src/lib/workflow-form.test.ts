import { describe, expect, it } from 'vitest';
import {
  makeStepKey,
  toFormValues,
  toWorkflowPayload,
  type WorkflowFormValues,
} from './workflow-form';
import type { Workflow } from '../api/types';

const base: WorkflowFormValues = {
  name: 'Check',
  description: 'demo',
  isActive: true,
  concurrencyPolicy: 'FORBID',
  steps: [
    {
      stepKey: 'fetch',
      type: 'http',
      http: {
        method: 'GET',
        url: 'https://example.com',
        headers: [
          { key: 'Authorization', value: 'Bearer ${secret:token}' },
          { key: '', value: 'bỏ qua' },
        ],
        body: '',
        timeoutMs: null,
      },
      nextStepKey: 'check',
    },
    {
      stepKey: 'check',
      type: 'condition',
      condition: { field: 'steps.fetch.status', operator: 'eq', valueType: 'number', value: 200 },
      onTrueStepKey: null,
      onFalseStepKey: null,
    },
  ],
};

describe('toWorkflowPayload', () => {
  it('map HTTP: headers → record, timeout rỗng bị bỏ', () => {
    const payload = toWorkflowPayload(base);
    expect(payload.steps[0]).toEqual({
      stepKey: 'fetch',
      type: 'http',
      config: {
        method: 'GET',
        url: 'https://example.com',
        headers: { Authorization: 'Bearer ${secret:token}' },
      },
      nextStepKey: 'check',
    });
  });

  it('map condition: giữ kiểu number', () => {
    const payload = toWorkflowPayload(base);
    expect(payload.steps[1]).toEqual({
      stepKey: 'check',
      type: 'condition',
      config: { field: 'steps.fetch.status', operator: 'eq', value: 200 },
      onTrueStepKey: null,
      onFalseStepKey: null,
    });
  });

  it('body JSON string → object', () => {
    const values = structuredClone(base);
    values.steps[0]!.http!.body = '{"a":1}';
    const payload = toWorkflowPayload(values);
    expect(payload.steps[0]?.config).toMatchObject({ body: { a: 1 } });
  });

  it('body JSON hỏng → throw message rõ ràng', () => {
    const values = structuredClone(base);
    values.steps[0]!.http!.body = '{oops}';
    expect(() => toWorkflowPayload(values)).toThrow('Body của bước "fetch" phải là JSON hợp lệ');
  });

  it('description rỗng → null', () => {
    const payload = toWorkflowPayload({ ...base, description: '  ' });
    expect(payload.description).toBeNull();
  });
});

describe('toFormValues', () => {
  it('round-trip HTTP + condition', () => {
    const workflow: Workflow = {
      id: 'wf',
      name: 'Check',
      description: 'demo',
      version: 1,
      isActive: true,
      concurrencyPolicy: 'FORBID',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      steps: [
        {
          stepKey: 'fetch',
          type: 'http',
          config: {
            method: 'GET',
            url: 'https://example.com',
            headers: { Authorization: 'Bearer ${secret:token}' },
            timeoutMs: 5000,
          },
          nextStepKey: 'check',
          onTrueStepKey: null,
          onFalseStepKey: null,
          position: 0,
        },
        {
          stepKey: 'check',
          type: 'condition',
          config: { field: 'steps.fetch.status', operator: 'eq', value: 200 },
          nextStepKey: null,
          onTrueStepKey: null,
          onFalseStepKey: null,
          position: 1,
        },
      ],
    };

    const form = toFormValues(workflow);
    expect(form.steps[0]?.http?.headers).toEqual([{ key: 'Authorization', value: 'Bearer ${secret:token}' }]);
    expect(form.steps[0]?.http?.timeoutMs).toBe(5000);
    expect(form.steps[1]?.condition?.valueType).toBe('number');

    expect(toWorkflowPayload(form).steps[0]).toEqual({
      stepKey: 'fetch',
      type: 'http',
      config: {
        method: 'GET',
        url: 'https://example.com',
        headers: { Authorization: 'Bearer ${secret:token}' },
        timeoutMs: 5000,
      },
      nextStepKey: 'check',
    });
  });
});

describe('makeStepKey', () => {
  it('sinh key chưa tồn tại', () => {
    expect(makeStepKey('step', ['step_1', 'step_2'])).toBe('step_3');
  });
});
