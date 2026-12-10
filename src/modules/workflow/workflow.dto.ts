export type HttpStepConfig = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
};

export type ConditionStepConfig = {
  field: string;
  operator: 'eq' | 'neq' | 'gt' | 'lt' | 'contains';
  value: string | number | boolean;
};

export type DelayStepConfig = {
  durationMs: number;
};

export type WorkflowStepDTO =
  | {
      stepKey: string;
      type: 'http';
      config: HttpStepConfig;
      nextStepKey: string | null;
      onTrueStepKey: null;
      onFalseStepKey: null;
      position: number;
    }
  | {
      stepKey: string;
      type: 'condition';
      config: ConditionStepConfig;
      nextStepKey: null;
      onTrueStepKey: string | null;
      onFalseStepKey: string | null;
      position: number;
    }
  | {
      stepKey: string;
      type: 'delay';
      config: DelayStepConfig;
      nextStepKey: string | null;
      onTrueStepKey: null;
      onFalseStepKey: null;
      position: number;
    };

export type ConcurrencyPolicy = 'ALLOW' | 'FORBID' | 'REPLACE';

export interface WorkflowDefinitionDTO {
  id: string;
  userId: string;
  name: string;
  version: number;
  isActive: boolean;
  concurrencyPolicy: ConcurrencyPolicy;
  steps: WorkflowStepDTO[];
}
