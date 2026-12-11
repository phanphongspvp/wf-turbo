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

// Response cho API: chỉ trường công khai, không lộ userId/deletedAt/model Prisma thô (#18)
export interface WorkflowStepResponse {
  stepKey: string;
  type: string;
  config: unknown;
  nextStepKey: string | null;
  onTrueStepKey: string | null;
  onFalseStepKey: string | null;
  position: number;
}

export interface WorkflowResponse {
  id: string;
  name: string;
  description: string | null;
  version: number;
  isActive: boolean;
  concurrencyPolicy: string;
  createdAt: Date;
  updatedAt: Date;
  steps: WorkflowStepResponse[];
}

interface WorkflowRowForResponse {
  id: string;
  name: string;
  description: string | null;
  version: number;
  isActive: boolean;
  concurrencyPolicy: string;
  createdAt: Date;
  updatedAt: Date;
  steps: Array<{
    stepKey: string;
    type: string;
    config: unknown;
    nextStepKey: string | null;
    onTrueStepKey: string | null;
    onFalseStepKey: string | null;
    position: number;
  }>;
}

export function toWorkflowResponse(row: WorkflowRowForResponse): WorkflowResponse {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    version: row.version,
    isActive: row.isActive,
    concurrencyPolicy: row.concurrencyPolicy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    steps: row.steps.map((step) => ({
      stepKey: step.stepKey,
      type: step.type,
      config: step.config,
      nextStepKey: step.nextStepKey,
      onTrueStepKey: step.onTrueStepKey,
      onFalseStepKey: step.onFalseStepKey,
      position: step.position,
    })),
  };
}
