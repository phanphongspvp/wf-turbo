import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../entrypoints/api.js';
import { prisma } from '../../shared/db/prisma.js';

describe('Secret routes', () => {
  const app = buildApp();
  const email = `secret-routes-${Date.now()}@example.com`;
  let token = '';
  let userId = '';

  beforeAll(async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email, password: 'password123' },
    });
    token = reg.json().accessToken as string;
    userId = reg.json().user.id as string;
  });

  afterAll(async () => {
    await prisma.secret.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await app.close();
    await prisma.$disconnect();
  });

  it('POST /secrets → GET list → DELETE (không trả value)', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/secrets',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'api_token', value: 's3cr3t-value' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ name: 'api_token' });

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/secrets',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(list.statusCode).toBe(200);
    const items = list.json().data as Array<Record<string, unknown>>;
    expect(items.some((item) => item.name === 'api_token')).toBe(true);
    expect(items[0]).not.toHaveProperty('value');
    expect(items[0]).not.toHaveProperty('ciphertext');

    const removed = await app.inject({
      method: 'DELETE',
      url: '/api/v1/secrets/api_token',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(removed.statusCode).toBe(204);
  });

  it('chưa đăng nhập → 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/secrets' });
    expect(res.statusCode).toBe(401);
  });
});
