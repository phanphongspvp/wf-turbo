import { AppError, ConflictError, NotFoundError } from '../../../shared/errors/app-error.js';
import { eventBus } from '../../../shared/events/event-bus.js';
import { canCancelExecution, canRetryExecution } from '../domain/execution-state.js';
import type { ExecutionRecord, TriggerType, WorkflowSnapshot } from '../domain/execution-types.js';
import type { WorkflowRunner } from '../domain/workflow-runner.js';
import type {
  CreateExecutionParams,
  ExecutionRepository,
  JobQueue,
  WorkflowDefinitionProvider,
} from './ports.js';

export class ExecutionUseCases {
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
    if (params.idempotencyKey) {
      const existing = await this.repo.findByIdempotencyKey(
        params.workflowId,
        params.idempotencyKey,
      );
      if (existing) {
        return existing;
      }
    }

    const wf = await this.workflowProvider.getDefinition(params.workflowId, params.userId);
    if (!wf.isActive) {
      throw new AppError(422, 'WORKFLOW_INACTIVE', 'Workflow đang bị tắt, không thể thực thi.');
    }

    const snapshot: WorkflowSnapshot = {
      workflowId: wf.id,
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

  // ADR-003: REPLACE hủy execution đang hoạt động; FORBID/ALLOW để DB index quyết định
  private enqueue(params: CreateExecutionParams): Promise<ExecutionRecord> {
    return params.concurrencyPolicy === 'REPLACE'
      ? this.repo.replaceActiveAndCreatePending(params)
      : this.repo.createPending(params);
  }

  async processNextJob(): Promise<boolean> {
    const job = await this.queue.claimNextPendingJob();
    if (!job) {
      return false;
    }

    const result = await this.runner.run(job.workflowSnapshot, {
      onStepStart: (step, input) => this.repo.createStepRecord(job.id, step, input),
      onStepSuccess: (stepRecordId, _step, output) =>
        this.repo.completeStepRecord(stepRecordId, output),
      onStepFailure: (stepRecordId, _step, errorMessage) =>
        this.repo.failStepRecord(stepRecordId, errorMessage),
      onLog: (level, message, stepRecordId) =>
        this.repo.appendLog(job.id, level, message, stepRecordId),
    });

    const finalStatus = result.succeeded ? 'SUCCEEDED' : 'FAILED';
    const updated = await this.repo.markFinished(
      job.id,
      job.lockVersion,
      finalStatus,
      result.errorMessage,
    );

    if (updated) {
      eventBus.emit(result.succeeded ? 'execution.succeeded' : 'execution.failed', {
        executionId: job.id,
        workflowId: job.workflowId,
        errorMessage: result.errorMessage,
      });
    }

    return true;
  }
}
