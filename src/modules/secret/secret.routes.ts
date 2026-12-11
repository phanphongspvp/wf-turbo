import type { FastifyInstance } from 'fastify';
import { getAuthUser, requireAuth } from '../auth/index.js';
import { secretInputSchema, secretNameParamSchema } from './secret.schema.js';
import { secretService } from './secret.service.js';

export async function secretRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.post('/secrets', async (request, reply) => {
    const input = secretInputSchema.parse(request.body);
    const secret = await secretService.create(getAuthUser(request).sub, input.name, input.value);
    return reply.status(201).send(secret);
  });

  app.get('/secrets', async (request, reply) => {
    const secrets = await secretService.list(getAuthUser(request).sub);
    return reply.status(200).send({ data: secrets });
  });

  app.delete('/secrets/:name', async (request, reply) => {
    const { name } = secretNameParamSchema.parse(request.params);
    await secretService.remove(getAuthUser(request).sub, name);
    return reply.status(204).send();
  });
}
