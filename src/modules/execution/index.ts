import { eventBus } from '../../shared/events/event-bus.js';
import { secretService } from '../secret/index.js';
import { workflowService } from '../workflow/index.js';
import { ExecutionUseCases } from './application/execution.use-cases.js';
import { ScheduledExecutionUseCase } from './application/scheduled-execution.use-case.js';
import { WorkflowRunner } from './domain/workflow-runner.js';
import { createExecutionRoutes } from './http/execution.routes.js';
import { FetchHttpClient, SystemClock } from './infrastructure/fetch-http-client.js';
import { PostgresJobQueue } from './infrastructure/postgres-job-queue.js';
import { PrismaExecutionRepository } from './infrastructure/prisma-execution.repository.js';

const executionRepo = new PrismaExecutionRepository();
// ADR-003: lease 30s, heartbeat mỗi lease/3 = 10s
const LEASE_MS = 30_000;
const jobQueue = new PostgresJobQueue(LEASE_MS);
const runner = new WorkflowRunner(new FetchHttpClient(), new SystemClock(), secretService);

export const executionUseCases = new ExecutionUseCases(
  executionRepo,
  jobQueue,
  workflowService,
  runner,
);

export const executionRoutes = createExecutionRoutes(executionUseCases);
export const scheduledExecutionUseCase = new ScheduledExecutionUseCase(
  executionRepo,
  workflowService,
);
export type { ScheduleExecutionOutcome } from './application/ports.js';

// Phá phụ thuộc vòng (Bài 3): lắng nghe event workflow.deleted để tự hủy execution đang hoạt động
eventBus.on<{ workflowId: string }>('workflow.deleted', async ({ workflowId }) => {
  await executionRepo.cancelActiveByWorkflow(workflowId);
});
