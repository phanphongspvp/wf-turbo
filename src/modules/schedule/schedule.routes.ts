import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getAuthUser, requireAuth } from '../auth/index.js';
import { createScheduleSchema, updateScheduleSchema } from './schedule.schema.js';
import { scheduleService } from './schedule.service.js';

const idParamSchema = z.object({ id: z.string().uuid('ID không hợp lệ') });

export async function scheduleRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.post('/workflows/:id/schedules', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const input = createScheduleSchema.parse(request.body);
    const schedule = await scheduleService.createForWorkflow(
      getAuthUser(request).sub,
      id,
      input,
    );
    return reply.status(201).send(schedule);
  });

  app.get('/workflows/:id/schedules', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const schedules = await scheduleService.listForWorkflow(getAuthUser(request).sub, id);
    return reply.status(200).send({ data: schedules });
  });

  app.patch('/schedules/:id', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    const input = updateScheduleSchema.parse(request.body);
    const schedule = await scheduleService.update(getAuthUser(request).sub, id, input);
    return reply.status(200).send(schedule);
  });

  app.delete('/schedules/:id', async (request, reply) => {
    const { id } = idParamSchema.parse(request.params);
    await scheduleService.remove(getAuthUser(request).sub, id);
    return reply.status(204).send();
  });
}
