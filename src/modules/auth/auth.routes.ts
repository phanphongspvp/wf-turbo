import type { FastifyInstance } from 'fastify';
import { getAuthUser, requireAuth } from './auth.middleware.js';
import { authCredentialsSchema, meUpdateSchema } from './auth.schema.js';
import { authService } from './auth.service.js';

// Chặn brute-force mật khẩu: 10 lần/phút cho mỗi IP trên các endpoint xác thực
const authRateLimit = { rateLimit: { max: 10, timeWindow: '1 minute' } };

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/auth/register', { config: authRateLimit }, async (request, reply) => {
    const input = authCredentialsSchema.parse(request.body);
    const user = await authService.register(input);
    const token = app.jwt.sign({ sub: user.id, email: user.email });
    return reply.status(201).send({ user, accessToken: token });
  });

  app.post('/auth/login', { config: authRateLimit }, async (request, reply) => {
    const input = authCredentialsSchema.parse(request.body);
    const user = await authService.verifyCredentials(input);
    const token = app.jwt.sign({ sub: user.id, email: user.email });
    return reply.status(200).send({ user, accessToken: token });
  });

  app.get('/me', { preHandler: requireAuth }, async (request, reply) => {
    const me = await authService.getMe(getAuthUser(request).sub);
    return reply.status(200).send(me);
  });

  app.patch('/me', { preHandler: requireAuth }, async (request, reply) => {
    const input = meUpdateSchema.parse(request.body);
    const me = await authService.updateTimezone(getAuthUser(request).sub, input.timezone);
    return reply.status(200).send(me);
  });
}
