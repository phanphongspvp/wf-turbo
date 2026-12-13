import type { StepType } from '../api/types';
import { makeStepKey, type StepFormValue } from './workflow-form';

export function defaultStep(type: StepType, existing: string[]): StepFormValue {
  const stepKey = makeStepKey(type, existing);
  if (type === 'condition') {
    return {
      stepKey,
      type,
      condition: { field: '', operator: 'eq', valueType: 'string', value: '' },
      onTrueStepKey: null,
      onFalseStepKey: null,
    };
  }
  if (type === 'delay') {
    return {
      stepKey,
      type,
      delay: { durationMs: 1000 },
      nextStepKey: null,
      onTrueStepKey: null,
      onFalseStepKey: null,
    };
  }
  return {
    stepKey,
    type: 'http',
    http: { method: 'GET', url: '', headers: [], body: '', timeoutMs: null },
    nextStepKey: null,
    onTrueStepKey: null,
    onFalseStepKey: null,
  };
}
