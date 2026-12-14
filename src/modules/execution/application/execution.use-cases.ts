import { AppError, ConflictError, NotFoundError } from '../../../shared/errors/app-error.js';
import { logger } from '../../../shared/logger/logger.js';
import { canCancelExecution, canRetryExecution } from '../domain/execution-state.js';
import type {
  ExecutionRecord,
  ExecutionStatus,
  TriggerType,
  WorkflowSnapshot,
} from '../domain/execution-types.js';
import type { WorkflowRunner } from '../domain/workflow-runner.js';
import type {
  CreateExecutionParams,
  ExecutionListPage,
  ExecutionRepository,
  JobQueue,
  WorkflowDefinitionProvider,
} from './ports.js';

const SHUTDOWN_MESSAGE = 'Worker shutdown, job được trả về hàng đợi.';

export class ExecutionUseCases {
  // ADR-003 §3.3: reaper không chạy mỗi vòng poll của mọi worker mà theo chu kỳ lease/2
  private lastReapAt = 0;

  // Nhận WorkflowRunner đã lắp sẵn port (HTTP client, Clock) từ composition root (index.ts)
  constructor(
    private readonly repo: ExecutionRepository,
    private readonly queue: JobQueue,
    private readonly workflowProvider: WorkflowDefinitionProvider,
    private readonly runner: WorkflowRunner,
  ) {}

  async startExecution(params: {
    workflowId: string;
    userId?: string;
    triggerType: TriggerType;
    idempotencyKey?: string;
  }): Promise<ExecutionRecord> {
    // Kiểm tra quyền sở hữu workflow TRƯỚC khi tra Idempotency-Key: không để lộ execution
    // của workflow người khác qua key đoán được.
    const wf = await this.workflowProvider.getDefinition(params.workflowId, params.userId);

    if (params.idempotencyKey) {
      const existing = await this.repo.findByIdempotencyKey(
        params.workflowId,
        params.idempotencyKey,
      );
      if (existing) {
        return existing;
      }
    }

    if (!wf.isActive) {
      throw new AppError(422, 'WORKFLOW_INACTIVE', 'Workflow đang bị tắt, không thể thực thi.');
    }

    const snapshot: WorkflowSnapshot = {
      workflowId: wf.id,
      userId: wf.userId,
      name: wf.name,
      version: wf.version,
      steps: wf.steps,
    };

    return this.enqueue({
      workflowId: wf.id,
      workflowVersion: wf.version,
      workflowSnapshot: snapshot,
      triggerType: params.triggerType,
      concurrencyPolicy: wf.concurrencyPolicy,
      idempotencyKey: params.idempotencyKey,
    });
  }

  async retryExecution(params: {
    executionId: string;
    userId: string;
    idempotencyKey?: string;
  }): Promise<ExecutionRecord> {
    const original = await this.repo.findById(params.executionId);
    if (!original) {
      throw new NotFoundError('Không tìm thấy Execution.');
    }

    // Kiểm tra quyền sở hữu workflow
    await this.workflowProvider.getDefinition(original.workflowId, params.userId);

    if (params.idempotencyKey) {
      const existing = await this.repo.findByIdempotencyKey(
        original.workflowId,
        params.idempotencyKey,
      );
      if (existing) {
        return existing;
      }
    }

    if (!canRetryExecution(original.status)) {
      throw new ConflictError(
        'EXECUTION_NOT_RETRYABLE',
        'Chỉ có thể retry Execution ở trạng thái FAILED.',
      );
    }

    // Retry dùng lại snapshot và policy của execution gốc (ADR-003 §3.1)
    return this.enqueue({
      workflowId: original.workflowId,
      workflowVersion: original.workflowVersion,
      workflowSnapshot: original.workflowSnapshot,
      triggerType: 'retry',
      concurrencyPolicy: original.concurrencyPolicy,
      idempotencyKey: params.idempotencyKey,
    });
  }

  async cancelExecution(params: { executionId: string; userId: string }): Promise<ExecutionRecord> {
    const execution = await this.repo.findById(params.executionId);
    if (!execution) {
      throw new NotFoundError('Không tìm thấy Execution.');
    }

    // Kiểm tra quyền sở hữu workflow
    await this.workflowProvider.getDefinition(execution.workflowId, params.userId);

    // cancel() trả null khi execution vừa kết thúc giữa lúc đọc và lúc hủy
    const cancelled = canCancelExecution(execution.status)
      ? await this.repo.cancel(execution.id)
      : null;
    if (!cancelled) {
      throw new ConflictError(
        'EXECUTION_NOT_CANCELLABLE',
        'Chỉ có thể hủy Execution ở trạng thái PENDING hoặc RUNNING.',
      );
    }
    return cancelled;
  }

  // Các query đọc đều kiểm tra quyền sở hữu qua port, không gọi thẳng service module Workflow
  async getExecutionForUser(
    executionId: string,
    userId: string,
  ): Promise<ExecutionRecord & { steps: unknown[] }> {
    const execution = await this.repo.findByIdWithSteps(executionId);
    if (!execution) {
      throw new NotFoundError('Không tìm thấy Execution.');
    }
    await this.workflowProvider.assertOwnership(execution.workflowId, userId);
    return execution;
  }

  async listWorkflowExecutionsForUser(params: {
    workflowId: string;
    userId: string;
    cursor?: string;
    limit: number;
    status?: ExecutionStatus;
  }): Promise<ExecutionListPage> {
    await this.workflowProvider.assertOwnership(params.workflowId, params.userId);
    return this.repo.listByWorkflow(params.workflowId, {
      cursor: params.cursor,
      limit: params.limit,
      status: params.status,
    });
  }

  async listUserExecutions(params: {
    userId: string;
    cursor?: string;
    limit: number;
    status?: ExecutionStatus;
  }): Promise<ExecutionListPage> {
    const workflowIds = await this.workflowProvider.listIdsByUser(params.userId);
    if (workflowIds.length === 0) {
      return { data: [], pagination: { nextCursor: null, hasMore: false } };
    }
    return this.repo.listByUser(workflowIds, {
      cursor: params.cursor,
      limit: params.limit,
      status: params.status,
    });
  }

  async listExecutionLogsForUser(params: {
    executionId: string;
    userId: string;
    limit: number;
  }): Promise<unknown[]> {
    const execution = await this.repo.findById(params.executionId);
    if (!execution) {
      throw new NotFoundError('Không tìm thấy Execution.');
    }
    await this.workflowProvider.assertOwnership(execution.workflowId, params.userId);
    return this.repo.listLogs(params.executionId, params.limit);
  }

  // ADR-003: REPLACE hủy execution đang hoạt động; FORBID/ALLOW để DB index quyết định
  private enqueue(params: CreateExecutionParams): Promise<ExecutionRecord> {
    return params.concurrencyPolicy === 'REPLACE'
      ? this.repo.replaceActiveAndCreatePending(params)
      : this.repo.createPending(params);
  }

  // stopSignal: worker shutdown hết thời gian drain (ADR-004) → abort job rồi trả về PENDING
  async processNextJob(stopSignal?: AbortSignal): Promise<boolean> {
    await this.reapExpiredLeasesIfDue();

    const job = await this.queue.claimNextPendingJob();
    if (!job) {
      return false;
    }

    const result = await this.runJob(job, stopSignal);

    // Job không còn thuộc worker này (bị hủy / REPLACE / reaper thu hồi) → không ghi kết quả cuối
    if (result.aborted) {
      if (stopSignal?.aborted) await this.releaseJob(job);
      return true;
    }

    const finalStatus = result.succeeded ? 'SUCCEEDED' : 'FAILED';
    const payload = {
      executionId: job.id,
      workflowId: job.workflowId,
      errorMessage: result.errorMessage,
    };
    // Trạng thái cuối + event ghi trong cùng transaction ra outbox (ADR-008)
    const outcome = await this.repo.markFinished(job.id, job.lockVersion, finalStatus, {
      errorMessage: result.errorMessage,
      retryable: result.retryable,
      successEvent: result.succeeded ? { topic: 'execution.succeeded', payload } : undefined,
      failureEvent: result.succeeded ? undefined : { topic: 'execution.failed', payload },
    });

    // ADR-007: lỗi tạm thời được đưa về PENDING để worker chạy lại sau backoff
    if (outcome === 'RETRIED') {
      await this.repo.appendLog(job.id, 'WARN', 'Job lỗi tạm thời, đã trả về hàng đợi để retry.');
    }

    return true;
  }

  // Chạy snapshot với heartbeat; job bị abort khi mất lease hoặc khi stopSignal kích hoạt
  private async runJob(job: ExecutionRecord, stopSignal?: AbortSignal) {
    const controller = new AbortController();
    const onStop = () => controller.abort(SHUTDOWN_MESSAGE);
    if (stopSignal?.aborted) onStop();
    stopSignal?.addEventListener('abort', onStop, { once: true });
    const stopHeartbeat = this.startHeartbeat(job, controller);
    try {
      return await this.runner.run(
        job.workflowSnapshot,
        {
          onStepStart: (step, input) =>
            this.repo.createStepRecord(job.id, job.attempts, step, input),
          onStepSuccess: (stepRecordId, _step, output) =>
            this.repo.completeStepRecord(stepRecordId, output),
          onStepFailure: (stepRecordId, _step, errorMessage) =>
            this.repo.failStepRecord(stepRecordId, errorMessage),
          onStepAborted: (stepRecordId, errorMessage) =>
            this.repo.abortStepRecord(stepRecordId, errorMessage),
          onLog: (level, message, stepRecordId) =>
            this.repo.appendLog(job.id, level, message, stepRecordId),
        },
        controller.signal,
      );
    } finally {
      stopHeartbeat();
      stopSignal?.removeEventListener('abort', onStop);
    }
  }

  // ADR-004 §3.1: chỉ release khi worker còn sở hữu job; job vừa bị hủy / REPLACE giữ nguyên
  private async releaseJob(job: ExecutionRecord): Promise<void> {
    const released = await this.queue.release(job.id, job.lockVersion);
    if (released) {
      await this.repo.appendLog(job.id, 'WARN', `${SHUTDOWN_MESSAGE} (lượt ${job.attempts})`);
    }
  }

  // ADR-003 §3.3: gia hạn lease mỗi leaseMs/3; heartbeat trả false → abort runner
  private startHeartbeat(job: ExecutionRecord, controller: AbortController): () => void {
    const timer = setInterval(() => {
      this.repo.heartbeat(job.id, job.lockVersion).then(
        (stillOwned) => {
          if (!stillOwned) controller.abort();
        },
        // Lỗi DB tạm thời: log để truy vết; nếu kéo dài quá lease, reaper sẽ thu hồi job
        (err) => {
          logger.warn({ err, executionId: job.id }, 'Heartbeat thất bại');
        },
      );
    }, this.queue.leaseMs / 3);
    return () => clearInterval(timer);
  }

  // Worker chết giữa chừng → job kẹt RUNNING; quét mỗi lease/2 là đủ (trễ thu hồi tối đa lease/2)
  private async reapExpiredLeasesIfDue(): Promise<void> {
    const now = Date.now();
    if (now - this.lastReapAt < this.queue.leaseMs / 2) return;
    this.lastReapAt = now;
    await this.reapExpiredLeases();
  }

  private async reapExpiredLeases(): Promise<void> {
    // Queue ghi event execution.failed vào outbox trong cùng transaction thu hồi (ADR-008)
    await this.queue.reapExpiredLeases();
  }
}
