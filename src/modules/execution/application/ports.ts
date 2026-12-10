import type {
  ConcurrencyPolicy,
  ExecutionRecord,
  ExecutionStatus,
  SnapshotStep,
  TriggerType,
  WorkflowSnapshot,
} from '../domain/execution-types.js';
import type { RunnerClock, RunnerHttpClient } from '../domain/workflow-runner.js';

export interface CreateExecutionParams {
  workflowId: string;
  workflowVersion: number;
  workflowSnapshot: WorkflowSnapshot;
  triggerType: TriggerType;
  concurrencyPolicy: ConcurrencyPolicy;
  idempotencyKey?: string;
}

export interface ExecutionListPage {
  data: ExecutionRecord[];
  pagination: {
    nextCursor: string | null;
    hasMore: boolean;
  };
}

export interface ExecutionRepository {
  findById(executionId: string): Promise<ExecutionRecord | null>;
  findByIdWithSteps(executionId: string): Promise<(ExecutionRecord & { steps: unknown[] }) | null>;
  findByIdempotencyKey(workflowId: string, idempotencyKey: string): Promise<ExecutionRecord | null>;
  /**
   * Tạo execution PENDING. Vi phạm uq_executions_active_per_workflow (FORBID/REPLACE)
   * → ConflictError CONCURRENT_LIMIT_EXCEEDED. Trùng Idempotency-Key → trả execution cũ.
   */
  createPending(params: CreateExecutionParams): Promise<ExecutionRecord>;
  /** REPLACE: hủy execution đang hoạt động rồi tạo execution mới trong cùng một transaction. */
  replaceActiveAndCreatePending(params: CreateExecutionParams): Promise<ExecutionRecord>;
  /** Hủy nếu còn PENDING/RUNNING; trả null nếu trạng thái đã đổi trước đó. */
  cancel(executionId: string): Promise<ExecutionRecord | null>;
  listByWorkflow(
    workflowId: string,
    options: { cursor?: string; limit: number; status?: ExecutionStatus },
  ): Promise<ExecutionListPage>;
  listLogs(executionId: string, limit: number): Promise<unknown[]>;
  markFinished(
    executionId: string,
    lockVersion: number,
    status: 'SUCCEEDED' | 'FAILED',
    errorMessage?: string,
  ): Promise<boolean>;
  cancelActiveByWorkflow(workflowId: string): Promise<number>;
  createStepRecord(executionId: string, step: SnapshotStep, input: unknown): Promise<string>;
  completeStepRecord(stepRecordId: string, output: unknown): Promise<void>;
  failStepRecord(stepRecordId: string, errorMessage: string): Promise<void>;
  appendLog(
    executionId: string,
    level: 'INFO' | 'WARN' | 'ERROR',
    message: string,
    executionStepId?: string,
  ): Promise<void>;
}

export interface JobQueue {
  claimNextPendingJob(): Promise<ExecutionRecord | null>;
}

export interface WorkflowDefinitionProvider {
  getDefinition(
    workflowId: string,
    userId?: string,
  ): Promise<{
    id: string;
    userId: string;
    name: string;
    version: number;
    isActive: boolean;
    concurrencyPolicy: ConcurrencyPolicy;
    steps: SnapshotStep[];
  }>;
}

export type { RunnerClock, RunnerHttpClient };
