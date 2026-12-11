import fastifyJwt from '@fastify/jwt';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '../../shared/errors/app-error.js';
import { getAuthUser, requireAuth } from './auth.middleware.js';

const app = Fastify();
app.register(fastifyJwt, { secret: 'middleware-test-secret-'.padEnd(32, 'x'), sign: { expiresIn: '1h' } });
// Chỉ map AppError về đúng status để test quan sát được 401 thay vì 500 mặc định của Fastify
app.setErrorHandler((error, _request, reply) => {
  const statusCode = error instanceof AppError ? error.statusCode : 500;
  return reply.status(statusCode).send({ code: error instanceof AppError ? error.code : 'INTERNAL' });
});
app.get('/protected', { preHandler: requireAuth }, async (request) => getAuthUser(request));

describe('Auth middleware — xác thực Bearer token', () => {
  beforeAll(async () => {
    // app.jwt chỉ có sau khi plugin register hoàn tất
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('token hợp lệ → gắn authUser vào request', async () => {
    const token = app.jwt.sign({ sub: 'user-1', email: 'user@example.com' });
    const res = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ sub: 'user-1', email: 'user@example.com' });
  });

  it('token ký có exp (không phải token vĩnh viễn)', () => {
    const token = app.jwt.sign({ sub: 'user-1', email: 'user@example.com' });
    const payload = app.jwt.decode<{ iat: number; exp: number }>(token);
    expect(payload).not.toBeNull();
    if (!payload) throw new Error('Token vừa ký phải decode được');
    expect(payload.exp).toBeGreaterThan(payload.iat);
  });

  it('thiếu token → 401 UNAUTHORIZED', async () => {
    const res = await app.inject({ method: 'GET', url: '/protected' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: 'UNAUTHORIZED' });
  });

  it('token rác / sai chữ ký → 401', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: 'Bearer not-a-real-token' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('token đã hết hạn → 401', async () => {
    const expired = app.jwt.sign(
      { sub: 'user-1', email: 'user@example.com' },
      { expiresIn: -10 },
    );
    const res = await app.inject({
      method: 'GET',
      url: '/protected',
      headers: { authorization: `Bearer ${expired}` },
    });
    expect(res.statusCode).toBe(401);
  });
});
