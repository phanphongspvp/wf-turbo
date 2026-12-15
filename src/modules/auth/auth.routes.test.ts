import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../entrypoints/api.js';
import { prisma } from '../../shared/db/prisma.js';

describe('Auth /me routes — timezone tài khoản', () => {
  const app = buildApp();
  const email = `me-routes-${Date.now()}@example.com`;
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
    await prisma.user.delete({ where: { id: userId } });
    await app.close();
    await prisma.$disconnect();
  });

  it('GET /me trả id, email, timezone mặc định UTC', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: userId, email, timezone: 'UTC' });
  });

  it('PATCH /me timezone hợp lệ → đổi; timezone sai → 400 VALIDATION_ERROR', async () => {
    const invalid = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { timezone: 'Mars/Olympus' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const valid = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { timezone: 'Asia/Ho_Chi_Minh' },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.json()).toEqual({ id: userId, email, timezone: 'Asia/Ho_Chi_Minh' });
  });

  it('chưa đăng nhập → 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/me' });
    expect(res.statusCode).toBe(401);
  });
});
