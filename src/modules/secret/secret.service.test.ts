import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../shared/db/prisma.js';
import { ConflictError, NotFoundError } from '../../shared/errors/app-error.js';
import { secretService } from './secret.service.js';

describe('SecretService (PostgreSQL)', () => {
  const runId = Date.now();
  let userId = '';

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `secret-service-${runId}@example.com`, passwordHash: 'x' },
      select: { id: true },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.secret.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it('create lưu ciphertext (không plaintext), list không trả value, resolve giải mã đúng', async () => {
    const created = await secretService.create(userId, 'stripe_key', 'sk_live_123456');
    expect(created.name).toBe('stripe_key');

    const row = await prisma.secret.findUniqueOrThrow({
      where: { userId_name: { userId, name: 'stripe_key' } },
    });
    expect(row.ciphertext).not.toContain('sk_live_123456');
    expect(row.iv).toBeTruthy();
    expect(row.tag).toBeTruthy();

    const list = await secretService.list(userId);
    expect(list.map((secret) => secret.name)).toContain('stripe_key');
    expect(Object.keys(list[0] ?? {})).not.toContain('ciphertext');

    expect(await secretService.resolve(userId, 'stripe_key')).toBe('sk_live_123456');
  });

  it('trùng tên → ConflictError', async () => {
    await expect(
      secretService.create(userId, 'stripe_key', 'another'),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('resolve secret của user khác / không tồn tại → NotFoundError', async () => {
    await expect(
      secretService.resolve('00000000-0000-0000-0000-000000000000', 'stripe_key'),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('remove xóa secret; xóa lần hai → NotFoundError', async () => {
    await secretService.remove(userId, 'stripe_key');
    await expect(secretService.resolve(userId, 'stripe_key')).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(secretService.remove(userId, 'stripe_key')).rejects.toBeInstanceOf(NotFoundError);
  });
});
