import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { getAuthUser, requireAuth } from '../../auth/index.js';
import type { ExecutionUseCases } from '../application/execution.use-cases.js';
import type { ExecutionRecord } from '../domain/execution-types.js';
import { toExecutionDetail, toExecutionSummary } from './execution.response.js';

const idParamSchema = z.object({ id: z.string().uuid('ID không hợp lệ') });
const idempotencyHeaderSchema = z.string().uuid('Idempotency-Key phải là UUID hợp lệ').optional();
const listQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int('limit phải là số nguyên').min(1).max(100).default(20),
  status: z
    .enum(['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED'])
    .optional(),
});
const logsQuerySchema = z.object({
  limit: z.coerce.number().int('limit phải là số nguyên').min(1).max(200).default(100),
});

function parseIdempotencyKey(request: FastifyRequest): string | undefined {
  const rawKey = request.headers['idempotency-key'];
  return idempotencyHeaderSchema.parse(typeof rawKey === 'string' ? rawKey : undefined);
}

// Response chuẩn cho tác vụ bất đồng bộ: 202 + link tra cứu trạng thái
function toAcceptedResponse(execution: ExecutionRecord) {
  return {
    executionId: execution.id,
    status: execution.status,
    statusUrl: `/api/v1/executions/${execution.id}`,
  };
}

// Command: thay đổi trạng thái, đi qua use-case (business rule + ADR-003 policy)
function registerCommandRoutes(app: FastifyInstance, useCases: ExecutionUseCases): void {
  app.post('/workflows/:id/executions', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const idempotencyKey = parseIdempotencyKey(request);

    const execution = await useCases.startExecution({
      workflowId: id,
      userId: getAuthUser(request).sub,
      triggerType: 'manual',
      idempotencyKey,
    });

    return reply.status(202).send(toAcceptedResponse(execution));
  });

  app.post('/executions/:id/retry', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const idempotencyKey = parseIdempotencyKey(request);

    const retried = await useCases.retryExecution({
      executionId: id,
      userId: getAuthUser(request).sub,
      idempotencyKey,
    });

    return reply.status(202).send(toAcceptedResponse(retried));
  });

  app.post('/executions/:id/cancel', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const cancelled = await useCases.cancelExecution({
      executionId: id,
      userId: getAuthUser(request).sub,
    });
    return reply.status(200).send({ executionId: cancelled.id, status: cancelled.status });
  });
}

// Query: chỉ đọc, đi qua use-case để kiểm tra quyền sở hữu qua port (không gọi thẳng module khác)
function registerQueryRoutes(app: FastifyInstance, useCases: ExecutionUseCases): void {
  app.get('/executions', async (request, reply) => {
    const { cursor, limit, status } = listQuerySchema.parse(request.query);

    const page = await useCases.listUserExecutions({
      userId: getAuthUser(request).sub,
      cursor,
      limit,
      status,
    });

    return reply.status(200).send({
      data: page.data.map(toExecutionSummary),
      pagination: page.pagination,
    });
  });

  app.get('/workflows/:id/executions', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const { cursor, limit, status } = listQuerySchema.parse(request.query);

    const page = await useCases.listWorkflowExecutionsForUser({
      workflowId: id,
      userId: getAuthUser(request).sub,
      cursor,
      limit,
      status,
    });

    return reply.status(200).send({
      data: page.data.map(toExecutionSummary),
      pagination: page.pagination,
    });
  });

  app.get('/executions/:id', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const execution = await useCases.getExecutionForUser(id, getAuthUser(request).sub);
    return reply.status(200).send(toExecutionDetail(execution));
  });

  app.get('/executions/:id/logs', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const { limit } = logsQuerySchema.parse(request.query);
    const logs = await useCases.listExecutionLogsForUser({
      executionId: id,
      userId: getAuthUser(request).sub,
      limit,
    });
    return reply.status(200).send({ data: logs });
  });
}

export function createExecutionRoutes(useCases: ExecutionUseCases) {
  return async function executionRoutes(app: FastifyInstance): Promise<void> {
    app.addHook('preHandler', requireAuth);
    registerCommandRoutes(app, useCases);
    registerQueryRoutes(app, useCases);
  };
}
