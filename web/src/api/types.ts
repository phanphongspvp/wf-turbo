export interface AuthUser {
  id: string;
  email: string;
  createdAt: string;
}

export interface Me {
  id: string;
  email: string;
  timezone: string;
}

export type MisfirePolicy = 'SKIP' | 'RUN_ONCE';

export interface Schedule {
  id: string;
  workflowId: string;
  cronExpr: string;
  timezone: string;
  misfirePolicy: MisfirePolicy;
  isActive: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateScheduleInput {
  cronExpr: string;
  misfirePolicy?: MisfirePolicy;
}

export interface UpdateScheduleInput {
  cronExpr?: string;
  misfirePolicy?: MisfirePolicy;
  isActive?: boolean;
}

export interface LoginResponse {
  user: AuthUser;
  accessToken: string;
}

export type StepType = 'http' | 'condition' | 'delay';
export type ConcurrencyPolicy = 'ALLOW' | 'FORBID' | 'REPLACE';

export interface WorkflowStep {
  stepKey: string;
  type: StepType;
  config: unknown;
  nextStepKey: string | null;
  onTrueStepKey: string | null;
  onFalseStepKey: string | null;
  position: number;
}

export interface Workflow {
  id: string;
  name: string;
  description: string | null;
  version: number;
  isActive: boolean;
  concurrencyPolicy: ConcurrencyPolicy;
  steps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStepInput {
  stepKey: string;
  type: StepType;
  config: unknown;
  nextStepKey?: string | null;
  onTrueStepKey?: string | null;
  onFalseStepKey?: string | null;
}

export interface WorkflowInput {
  name: string;
  description?: string | null;
  isActive?: boolean;
  concurrencyPolicy?: ConcurrencyPolicy;
  steps: WorkflowStepInput[];
}

export type ExecutionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'SKIPPED'
  | 'CANCELLED';

export interface ExecutionSummary {
  id: string;
  workflowId: string;
  workflowName: string;
  workflowVersion: number;
  triggerType: 'manual' | 'schedule' | 'retry';
  status: ExecutionStatus;
  concurrencyPolicy: ConcurrencyPolicy;
  attempts: number;
  failureCount: number;
  nextRetryAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface ExecutionStep {
  id: string;
  stepKey: string;
  stepType: StepType;
  attempt: number;
  status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'CANCELLED';
  input: unknown;
  output: unknown;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ExecutionDetail extends ExecutionSummary {
  steps: ExecutionStep[];
}

export interface ExecutionLog {
  id: string;
  executionId: string;
  executionStepId: string | null;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  metadata: unknown;
  createdAt: string;
}

export interface Secret {
  id: string;
  name: string;
  createdAt: string;
}

export interface Pagination {
  nextCursor: string | null;
  hasMore: boolean;
}

export interface Page<T> {
  data: T[];
  pagination: Pagination;
}

export interface ExecutionAccepted {
  executionId: string;
  status: ExecutionStatus;
  statusUrl: string;
}
