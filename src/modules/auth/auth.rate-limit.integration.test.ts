import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../entrypoints/api.js';

describe('Auth rate limit', () => {
  const app = buildApp();

  afterAll(async () => {
    await app.close();
  });

  it('login quá 10 lần/phút từ cùng IP → 429 RATE_LIMITED', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: 'nobody@example.com', password: 'password123' },
      });
      expect(res.statusCode).toBe(401);
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'nobody@example.com', password: 'password123' },
    });

    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('RATE_LIMITED');
  });
});
