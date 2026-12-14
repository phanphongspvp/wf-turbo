import { describe, expect, it } from 'vitest';
import { planAppend } from './step-defaults';
import type { StepFormValue } from './workflow-form';

function step(stepKey: string, type: StepFormValue['type'] = 'http', nextStepKey: string | null = null): StepFormValue {
  return { stepKey, type, nextStepKey };
}

describe('planAppend', () => {
  it('nối bước cuối nếu chưa có next', () => {
    const plan = planAppend([step('a')]);
    expect(plan.linkIndex).toBe(0);
    expect(plan.step.stepKey).not.toBe('a');
  });

  it('nối từ bước cuối, không đụng next của bước trước', () => {
    const steps = [step('a', 'http', 'b'), step('b')];
    const plan = planAppend(steps);
    expect(plan.linkIndex).toBe(1);
    expect(steps[0]?.nextStepKey).toBe('b');
  });

  it('không tự nối từ condition', () => {
    const plan = planAppend([step('check', 'condition')]);
    expect(plan.linkIndex).toBeNull();
  });
});
