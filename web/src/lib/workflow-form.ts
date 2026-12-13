import type {
  ConcurrencyPolicy,
  StepType,
  Workflow,
  WorkflowInput,
  WorkflowStepInput,
} from '../api/types';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type ConditionOperator = 'eq' | 'neq' | 'gt' | 'lt' | 'contains';
export type ValueType = 'string' | 'number' | 'boolean';

export interface HeaderRow {
  key: string;
  value: string;
}

export interface HttpFormValue {
  method: HttpMethod;
  url: string;
  headers: HeaderRow[];
  body: string;
  timeoutMs: number | null;
}

export interface ConditionFormValue {
  field: string;
  operator: ConditionOperator;
  valueType: ValueType;
  value: string | number | boolean;
}

export interface DelayFormValue {
  durationMs: number;
}

export interface StepFormValue {
  stepKey: string;
  type: StepType;
  http?: HttpFormValue;
  condition?: ConditionFormValue;
  delay?: DelayFormValue;
  nextStepKey?: string | null;
  onTrueStepKey?: string | null;
  onFalseStepKey?: string | null;
}

export interface WorkflowFormValues {
  name: string;
  description?: string;
  isActive: boolean;
  concurrencyPolicy: ConcurrencyPolicy;
  steps: StepFormValue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function parseBody(stepKey: string, body: string): unknown {
  const trimmed = body.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    throw new Error(`Body của bước "${stepKey}" phải là JSON hợp lệ`);
  }
}

function httpForm(step: { config: unknown }): HttpFormValue {
  const config = isRecord(step.config) ? step.config : {};
  const rawHeaders = isRecord(config.headers) ? config.headers : {};
  const headers = Object.entries(rawHeaders)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([key, value]) => ({ key, value }));

  return {
    method: (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(asString(config.method))
      ? asString(config.method)
      : 'GET') as HttpMethod,
    url: asString(config.url),
    headers,
    body: config.body === undefined ? '' : JSON.stringify(config.body, null, 2),
    timeoutMs: typeof config.timeoutMs === 'number' ? config.timeoutMs : null,
  };
}

function conditionForm(step: { config: unknown }): ConditionFormValue {
  const config = isRecord(step.config) ? step.config : {};
  const value = config.value;
  return {
    field: asString(config.field),
    operator: (['eq', 'neq', 'gt', 'lt', 'contains'].includes(asString(config.operator))
      ? asString(config.operator)
      : 'eq') as ConditionOperator,
    valueType: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string',
    value: typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : '',
  };
}

function delayForm(step: { config: unknown }): DelayFormValue {
  const config = isRecord(step.config) ? step.config : {};
  return { durationMs: typeof config.durationMs === 'number' ? config.durationMs : 1000 };
}

export function toFormValues(workflow: Workflow): WorkflowFormValues {
  return {
    name: workflow.name,
    description: workflow.description ?? '',
    isActive: workflow.isActive,
    concurrencyPolicy: workflow.concurrencyPolicy,
    steps: workflow.steps.map((step) => ({
      stepKey: step.stepKey,
      type: step.type,
      ...(step.type === 'http' ? { http: httpForm(step) } : {}),
      ...(step.type === 'condition' ? { condition: conditionForm(step) } : {}),
      ...(step.type === 'delay' ? { delay: delayForm(step) } : {}),
      nextStepKey: step.nextStepKey,
      onTrueStepKey: step.onTrueStepKey,
      onFalseStepKey: step.onFalseStepKey,
    })),
  };
}

function toStepPayload(step: StepFormValue): WorkflowStepInput {
  if (step.type === 'http') {
    const http = step.http ?? { method: 'GET', url: '', headers: [], body: '', timeoutMs: null };
    const headers = Object.fromEntries(
      http.headers.filter((row) => row.key.trim()).map((row) => [row.key.trim(), row.value]),
    );
    const body = parseBody(step.stepKey, http.body);
    return {
      stepKey: step.stepKey,
      type: 'http',
      config: {
        method: http.method,
        url: http.url.trim(),
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
        ...(http.timeoutMs === null ? {} : { timeoutMs: http.timeoutMs }),
        ...(body === undefined ? {} : { body }),
      },
      nextStepKey: step.nextStepKey ?? null,
    };
  }

  if (step.type === 'condition') {
    const condition = step.condition ?? {
      field: '',
      operator: 'eq',
      valueType: 'string',
      value: '',
    };
    const value =
      condition.valueType === 'number'
        ? Number(condition.value)
        : condition.valueType === 'boolean'
          ? condition.value === true || condition.value === 'true'
          : String(condition.value);
    return {
      stepKey: step.stepKey,
      type: 'condition',
      config: { field: condition.field.trim(), operator: condition.operator, value },
      onTrueStepKey: step.onTrueStepKey ?? null,
      onFalseStepKey: step.onFalseStepKey ?? null,
    };
  }

  return {
    stepKey: step.stepKey,
    type: 'delay',
    config: { durationMs: step.delay?.durationMs ?? 1000 },
    nextStepKey: step.nextStepKey ?? null,
  };
}

export function toWorkflowPayload(values: WorkflowFormValues): WorkflowInput {
  const description = values.description?.trim();
  return {
    name: values.name.trim(),
    description: description ? description : null,
    isActive: values.isActive,
    concurrencyPolicy: values.concurrencyPolicy,
    steps: values.steps.map(toStepPayload),
  };
}

export function makeStepKey(prefix: string, existing: string[]): string {
  const used = new Set(existing);
  let index = 1;
  while (used.has(`${prefix}_${index}`)) index += 1;
  return `${prefix}_${index}`;
}
