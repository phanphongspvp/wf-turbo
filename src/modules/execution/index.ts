import { eventBus } from '../../shared/events/event-bus.js';
import { workflowService } from '../workflow/index.js';
import { ExecutionUseCases } from './application/execution.use-cases.js';
import { createExecutionRoutes } from './http/execution.routes.js';
import { FetchHttpClient, SystemClock } from './infrastructure/fetch-http-client.js';
import { PostgresJobQueue } from './infrastructure/postgres-job-queue.js';
import { PrismaExecutionRepository } from './infrastructure/prisma-execution.repository.js';

const executionRepo = new PrismaExecutionRepository();
const jobQueue = new PostgresJobQueue();
const httpClient = new FetchHttpClient();
const clock = new SystemClock();

export const executionUseCases = new ExecutionUseCases(
  executionRepo,
  jobQueue,
  workflowService,
  httpClient,
  clock,
);

export const executionRoutes = createExecutionRoutes(executionUseCases, executionRepo);

// Phá phụ thuộc vòng (Bài 3): lắng nghe event workflow.deleted để tự hủy execution đang hoạt động
eventBus.on<{ workflowId: string }>('workflow.deleted', async ({ workflowId }) => {
  await executionRepo.cancelActiveByWorkflow(workflowId);
});
