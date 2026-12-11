import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getAuthUser, requireAuth } from '../auth/index.js';
import { toWorkflowResponse } from './workflow.dto.js';
import { workflowInputSchema } from './workflow.schema.js';
import { workflowService } from './workflow.service.js';

const idParamSchema = z.object({ id: z.string().uuid('Workflow ID không hợp lệ') });
const listQuerySchema = z.object({
  limit: z.coerce.number().int('limit phải là số nguyên').min(1).max(100).default(20),
});

export async function workflowRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.post('/workflows', async (request, reply) => {
    const input = workflowInputSchema.parse(request.body);
    const workflow = await workflowService.create(getAuthUser(request).sub, input);
    return reply.status(201).send(toWorkflowResponse(workflow));
  });

  app.get('/workflows', async (request, reply) => {
    const { limit } = listQuerySchema.parse(request.query);
    const workflows = await workflowService.listByUser(getAuthUser(request).sub, limit);
    return reply.status(200).send({ data: workflows.map(toWorkflowResponse) });
  });

  app.get('/workflows/:id', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const workflow = await workflowService.getForEdit(getAuthUser(request).sub, id);
    return reply.status(200).send(toWorkflowResponse(workflow));
  });

  app.put('/workflows/:id', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const input = workflowInputSchema.parse(request.body);
    const workflow = await workflowService.update(getAuthUser(request).sub, id, input);
    return reply.status(200).send(toWorkflowResponse(workflow));
  });

  app.delete('/workflows/:id', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    await workflowService.softDelete(getAuthUser(request).sub, id);
    return reply.status(204).send();
  });
}
