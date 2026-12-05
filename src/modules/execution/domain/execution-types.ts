export type ExecutionStatus = 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export type TriggerType = 'manual' | 'schedule' | 'retry';
export type StepStatus = 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED';

export interface SnapshotHttpStep {
  stepKey: string;
  type: 'http';
  config: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
    timeoutMs?: number;
  };
  nextStepKey: string | null;
}

export interface SnapshotConditionStep {
  stepKey: string;
  type: 'condition';
  config: {
    field: string;
    operator: 'eq' | 'neq' | 'gt' | 'lt' | 'contains';
    value: string | number | boolean;
  };
  onTrueStepKey: string | null;
  onFalseStepKey: string | null;
}

export interface SnapshotDelayStep {
  stepKey: string;
  type: 'delay';
  config: {
    durationMs: number;
  };
  nextStepKey: string | null;
}

export type SnapshotStep = SnapshotHttpStep | SnapshotConditionStep | SnapshotDelayStep;

export interface WorkflowSnapshot {
  workflowId: string;
  name: string;
  version: number;
  steps: SnapshotStep[];
}

export interface ExecutionRecord {
  id: string;
  workflowId: string;
  workflowVersion: number;
  triggerType: TriggerType;
  status: ExecutionStatus;
  workflowSnapshot: WorkflowSnapshot;
  attempts: number;
  maxAttempts: number;
  lockVersion: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}
