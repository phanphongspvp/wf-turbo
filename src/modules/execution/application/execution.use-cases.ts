import { AppError, ConflictError, NotFoundError } from '../../../shared/errors/app-error.js';
import { eventBus } from '../../../shared/events/event-bus.js';
import { canRetryExecution } from '../domain/execution-state.js';
import type { ExecutionRecord, TriggerType, WorkflowSnapshot } from '../domain/execution-types.js';
import { WorkflowRunner } from '../domain/workflow-runner.js';
import type {
  ExecutionRepository,
  JobQueue,
  RunnerClock,
  RunnerHttpClient,
  WorkflowDefinitionProvider,
} from './ports.js';

export class ExecutionUseCases {
  private readonly runner: WorkflowRunner;

  constructor(
    private readonly repo: ExecutionRepository,
    private readonly queue: JobQueue,
    private readonly workflowProvider: WorkflowDefinitionProvider,
    httpClient: RunnerHttpClient,
    clock: RunnerClock,
  ) {
    this.runner = new WorkflowRunner(httpClient, clock);
  }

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

    return this.repo.createPending({
      workflowId: wf.id,
      workflowVersion: wf.version,
      workflowSnapshot: snapshot,
      triggerType: params.triggerType,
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

    return this.repo.createPending({
      workflowId: original.workflowId,
      workflowVersion: original.workflowVersion,
      workflowSnapshot: original.workflowSnapshot,
      triggerType: 'retry',
      idempotencyKey: params.idempotencyKey,
    });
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
