import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { NotFoundError } from '../../../shared/errors/app-error.js';
import { requireAuth } from '../../auth/index.js';
import { workflowService } from '../../workflow/index.js';
import type { ExecutionUseCases } from '../application/execution.use-cases.js';
import type { ExecutionRepository } from '../application/ports.js';
import type { ExecutionStatus } from '../domain/execution-types.js';

const idParamSchema = z.object({ id: z.string().uuid('ID không hợp lệ') });
const idempotencyHeaderSchema = z.string().uuid('Idempotency-Key phải là UUID hợp lệ').optional();
const statusQuerySchema = z
  .enum(['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'])
  .optional();

export function createExecutionRoutes(
  useCases: ExecutionUseCases,
  repo: ExecutionRepository,
) {
  return async function executionRoutes(app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', requireAuth);

    app.post('/workflows/:id/executions', async (request, reply) => {
      const { id } = idParamSchema.parse(request.params);
      const rawKey = request.headers['idempotency-key'];
      const idempotencyKey = idempotencyHeaderSchema.parse(
        typeof rawKey === 'string' ? rawKey : undefined,
      );

      const execution = await useCases.startExecution({
        workflowId: id,
        userId: request.authUser!.sub,
        triggerType: 'manual',
        idempotencyKey,
      });

      return reply.status(202).send({
        executionId: execution.id,
        status: execution.status,
        statusUrl: `/api/v1/executions/${execution.id}`,
      });
    });

    app.get('/workflows/:id/executions', async (request, reply) => {
      const { id } = idParamSchema.parse(request.params);
      // Xác minh quyền sở hữu workflow
      await workflowService.getDefinition(id, request.authUser!.sub);

      const query = request.query as { cursor?: string; limit?: string; status?: string };
      const limit = query.limit ? Number(query.limit) : 20;
      const status: ExecutionStatus | undefined = statusQuerySchema.parse(query.status);

      const page = await repo.listByWorkflow(id, {
        cursor: query.cursor,
        limit,
        status,
      });

      return reply.status(200).send(page);
    });

    app.get('/executions/:id', async (request, reply) => {
      const { id } = idParamSchema.parse(request.params);
      const execution = await repo.findByIdWithSteps(id);
      if (!execution) {
        throw new NotFoundError('Không tìm thấy Execution.');
      }

      // Kiểm tra user có quyền sở hữu workflow của execution này
      await workflowService.getDefinition(execution.workflowId, request.authUser!.sub);

      return reply.status(200).send(execution);
    });

    app.get('/executions/:id/logs', async (request, reply) => {
      const { id } = idParamSchema.parse(request.params);
      const execution = await repo.findById(id);
      if (!execution) {
        throw new NotFoundError('Không tìm thấy Execution.');
      }
      await workflowService.getDefinition(execution.workflowId, request.authUser!.sub);

      const query = request.query as { limit?: string };
      const logs = await repo.listLogs(id, query.limit ? Number(query.limit) : 100);
      return reply.status(200).send({ data: logs });
    });

    app.post('/executions/:id/retry', async (request, reply) => {
      const { id } = idParamSchema.parse(request.params);
      const rawKey = request.headers['idempotency-key'];
      const idempotencyKey = idempotencyHeaderSchema.parse(
        typeof rawKey === 'string' ? rawKey : undefined,
      );

      const retried = await useCases.retryExecution({
        executionId: id,
        userId: request.authUser!.sub,
        idempotencyKey,
      });

      return reply.status(202).send({
        executionId: retried.id,
        status: retried.status,
        statusUrl: `/api/v1/executions/${retried.id}`,
      });
    });
  };
}
