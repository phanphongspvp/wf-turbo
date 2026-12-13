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

export interface AppendPlan {
  step: StepFormValue;
  linkIndex: number | null;
}

/** Thêm bước HTTP mới; tự nối từ bước cuối nếu bước đó chỉ có một nhánh và chưa nối. */
export function planAppend(steps: StepFormValue[]): AppendPlan {
  const step = defaultStep('http', steps.map((item) => item.stepKey));
  const linkIndex = steps.length > 0 ? steps.length - 1 : null;
  const last = linkIndex === null ? undefined : steps[linkIndex];
  return {
    step,
    linkIndex: last && last.type !== 'condition' && !last.nextStepKey ? linkIndex : null,
  };
}
