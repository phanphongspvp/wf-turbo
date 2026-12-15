import type { WorkflowSnapshot } from '../domain/execution-types.js';
import type {
  CreateScheduledSkippedParams,
  ExecutionRepository,
  ScheduleExecutionOutcome,
  WorkflowDefinition,
  WorkflowDefinitionProvider,
} from './ports.js';

function buildSnapshot(workflow: WorkflowDefinition): WorkflowSnapshot {
  return {
    workflowId: workflow.id,
    userId: workflow.userId,
    name: workflow.name,
    version: workflow.version,
    steps: workflow.steps,
  };
}

export class ScheduledExecutionUseCase {
  constructor(
    private readonly repo: ExecutionRepository,
    private readonly workflowProvider: WorkflowDefinitionProvider,
  ) {}

  async createExecution(params: {
    workflowId: string;
    scheduleId: string;
    scheduledAt: Date;
  }): Promise<ScheduleExecutionOutcome> {
    const workflow = await this.workflowProvider.getDefinition(params.workflowId);
    if (!workflow.isActive) return 'WORKFLOW_INACTIVE';

    const result = await this.repo.createScheduledPending({
      workflowId: workflow.id,
      workflowVersion: workflow.version,
      workflowSnapshot: buildSnapshot(workflow),
      concurrencyPolicy: workflow.concurrencyPolicy,
      scheduleId: params.scheduleId,
      scheduledAt: params.scheduledAt,
    });
    return result.outcome;
  }

  async recordSkipped(params: {
    workflowId: string;
    scheduleId: string;
    scheduledAt: Date;
    reason: string;
  }): Promise<ScheduleExecutionOutcome> {
    const workflow = await this.workflowProvider.getDefinition(params.workflowId);
    if (!workflow.isActive) return 'WORKFLOW_INACTIVE';

    const skipped: CreateScheduledSkippedParams = {
      workflowId: workflow.id,
      workflowVersion: workflow.version,
      workflowSnapshot: buildSnapshot(workflow),
      concurrencyPolicy: workflow.concurrencyPolicy,
      scheduleId: params.scheduleId,
      scheduledAt: params.scheduledAt,
      reason: params.reason,
    };
    const result = await this.repo.createScheduledSkipped(skipped);
    return result.outcome;
  }
}
