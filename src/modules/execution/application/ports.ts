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
  scheduleId?: string;
  scheduledAt?: Date;
}

export type ScheduleExecutionOutcome =
  | 'CREATED'
  | 'FORBIDDEN_BY_POLICY'
  | 'DUPLICATE_SLOT'
  | 'WORKFLOW_INACTIVE';

export interface CreateScheduledExecutionParams {
  workflowId: string;
  workflowVersion: number;
  workflowSnapshot: WorkflowSnapshot;
  concurrencyPolicy: ConcurrencyPolicy;
  scheduleId: string;
  scheduledAt: Date;
}

export type ScheduledCreateResult =
  | { outcome: 'CREATED'; execution: ExecutionRecord }
  | { outcome: 'DUPLICATE_SLOT' }
  | { outcome: 'FORBIDDEN_BY_POLICY' };

export interface CreateScheduledSkippedParams extends CreateScheduledExecutionParams {
  reason: string;
}

export type ScheduledSkipResult =
  | { outcome: 'CREATED'; execution: ExecutionRecord }
  | { outcome: 'DUPLICATE_SLOT' };

export type FinishOutcome = 'SUCCEEDED' | 'FAILED' | 'RETRIED' | 'STALE';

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
  createScheduledPending(params: CreateScheduledExecutionParams): Promise<ScheduledCreateResult>;
  createScheduledSkipped(params: CreateScheduledSkippedParams): Promise<ScheduledSkipResult>;
  /** Hủy nếu còn PENDING/RUNNING; trả null nếu trạng thái đã đổi trước đó. */
  cancel(executionId: string): Promise<ExecutionRecord | null>;
  listByWorkflow(
    workflowId: string,
    options: { cursor?: string; limit: number; status?: ExecutionStatus },
  ): Promise<ExecutionListPage>;
  /** Lịch sử execution xuyên các workflow đã cho (workflow do module Workflow lọc theo user). */
  listByUser(
    workflowIds: string[],
    options: { cursor?: string; limit: number; status?: ExecutionStatus },
  ): Promise<ExecutionListPage>;
  listLogs(executionId: string, limit: number): Promise<unknown[]>;
  /**
   * Ghi kết quả cuối. FAILED + retryable + còn lượt → đưa về PENDING (RETRIED), set next_retry_at.
   * successEvent/failureEvent được ghi vào outbox trong cùng transaction (ADR-007/008).
   */
  markFinished(
    executionId: string,
    lockVersion: number,
    status: 'SUCCEEDED' | 'FAILED',
    options?: {
      errorMessage?: string;
      retryable?: boolean;
      successEvent?: { topic: string; payload: unknown };
      failureEvent?: { topic: string; payload: unknown };
    },
  ): Promise<FinishOutcome>;
  cancelActiveByWorkflow(workflowId: string): Promise<number>;
  /**
   * Gia hạn lease (ADR-003 §3.3): locked_at = NOW() nếu job vẫn RUNNING và lock_version khớp.
   * false → job không còn thuộc worker này (bị hủy / REPLACE / reaper thu hồi).
   */
  heartbeat(executionId: string, lockVersion: number): Promise<boolean>;
  /** attempt: lượt chạy hiện tại của execution (ADR-004 §3.2). */
  createStepRecord(
    executionId: string,
    attempt: number,
    step: SnapshotStep,
    input: unknown,
  ): Promise<string>;
  completeStepRecord(stepRecordId: string, output: unknown): Promise<void>;
  failStepRecord(stepRecordId: string, errorMessage: string): Promise<void>;
  /** Đóng bước bị cắt ngang nếu còn RUNNING: CANCELLED khi execution đã bị hủy, ngược lại FAILED. */
  abortStepRecord(stepRecordId: string, errorMessage: string): Promise<void>;
  appendLog(
    executionId: string,
    level: 'INFO' | 'WARN' | 'ERROR',
    message: string,
    executionStepId?: string,
  ): Promise<void>;
}

export interface JobQueue {
  /** Thời hạn lease của job đã claim (giống visibility timeout của SQS). */
  readonly leaseMs: number;
  claimNextPendingJob(): Promise<ExecutionRecord | null>;
  /**
   * Reaper (ADR-003 §3.3): đánh FAILED các job RUNNING có heartbeat cuối cũ hơn leaseMs,
   * cùng các bước RUNNING của chúng. Trả về các job đã thu hồi.
   */
  reapExpiredLeases(): Promise<Array<{ id: string; workflowId: string }>>;
  /**
   * Trả job về PENDING khi worker shutdown (ADR-004 §3.1), chỉ khi worker còn sở hữu job
   * (RUNNING và lock_version khớp). false → job đã bị hủy / REPLACE / thu hồi, giữ nguyên.
   */
  release(executionId: string, lockVersion: number): Promise<boolean>;
}

export interface WorkflowDefinition {
  id: string;
  userId: string;
  name: string;
  version: number;
  isActive: boolean;
  concurrencyPolicy: ConcurrencyPolicy;
  steps: SnapshotStep[];
}

export interface WorkflowDefinitionProvider {
  getDefinition(workflowId: string, userId?: string): Promise<WorkflowDefinition>;
  /** Chỉ kiểm tra quyền sở hữu (nhẹ hơn load cả definition), ném NotFoundError nếu không sở hữu. */
  assertOwnership(workflowId: string, userId: string): Promise<void>;
  /** Danh sách workflow chưa xóa mềm của user — để module khác lọc dữ liệu mà không query chéo bảng. */
  listIdsByUser(userId: string): Promise<string[]>;
}

export type { RunnerClock, RunnerHttpClient };
