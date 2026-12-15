import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../../shared/db/prisma.js';
import { ConflictError, UnauthorizedError } from '../../shared/errors/app-error.js';
import { authService, getUserTimezone } from './auth.service.js';

describe('AuthService (PostgreSQL)', () => {
  const runId = Date.now();
  const email = `auth-service-${runId}@example.com`;
  const ghostEmail = `auth-ghost-${runId}@example.com`;
  const password = 'password123';
  const createdEmails = [email, ghostEmail];

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    await prisma.$disconnect();
  });

  it('register: lưu hash (không lưu plaintext) và không trả passwordHash', async () => {
    const user = await authService.register({ email, password });

    expect(user).toMatchObject({ id: expect.any(String), email });
    expect(user).not.toHaveProperty('passwordHash');

    const row = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(row.passwordHash).not.toBe(password);
    expect(row.passwordHash.startsWith('$2')).toBe(true);
  });

  it('register: email đã tồn tại → ConflictError 409', async () => {
    await expect(authService.register({ email, password })).rejects.toBeInstanceOf(ConflictError);
  });

  it('verifyCredentials: đúng mật khẩu trả user; sai mật khẩu hoặc email lạ đều 401', async () => {
    await expect(authService.verifyCredentials({ email, password })).resolves.toMatchObject({ email });

    await expect(
      authService.verifyCredentials({ email, password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(UnauthorizedError);

    await expect(
      authService.verifyCredentials({ email: ghostEmail, password }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('timezone mặc định UTC; updateTimezone đổi và getUserTimezone đọc đúng', async () => {
    const user = await authService.verifyCredentials({ email, password });
    await expect(getUserTimezone(user.id)).resolves.toBe('UTC');

    const updated = await authService.updateTimezone(user.id, 'Asia/Ho_Chi_Minh');
    expect(updated).toMatchObject({ id: user.id, email, timezone: 'Asia/Ho_Chi_Minh' });
    await expect(authService.getMe(user.id)).resolves.toMatchObject({ timezone: 'Asia/Ho_Chi_Minh' });
    await expect(getUserTimezone(user.id)).resolves.toBe('Asia/Ho_Chi_Minh');
  });
});
