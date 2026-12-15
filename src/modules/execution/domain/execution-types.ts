export type ExecutionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'SKIPPED'
  | 'CANCELLED';
export type TriggerType = 'manual' | 'schedule' | 'retry';
// ADR-003: luật chạy chồng của workflow, được chụp vào từng execution lúc trigger
export type ConcurrencyPolicy = 'ALLOW' | 'FORBID' | 'REPLACE';
export type StepStatus = 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'CANCELLED';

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
  // Chủ sở hữu workflow: dùng để resolve ${secret:<name>} lúc chạy (optional cho snapshot cũ)
  userId?: string;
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
  concurrencyPolicy: ConcurrencyPolicy;
  attempts: number;
  // ADR-007: số lần lỗi (không tính các lần release do shutdown)
  failureCount: number;
  maxAttempts: number;
  nextRetryAt: Date | null;
  lockVersion: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}
