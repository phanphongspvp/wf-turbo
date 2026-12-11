import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/db/prisma.js';
import { ConflictError, NotFoundError } from '../../shared/errors/app-error.js';
import { decryptSecret, encryptSecret } from './secret.crypto.js';

export interface SecretDTO {
  id: string;
  name: string;
  createdAt: Date;
}

class SecretService {
  async create(userId: string, name: string, value: string): Promise<SecretDTO> {
    const encrypted = encryptSecret(value);
    try {
      return await prisma.secret.create({
        data: { userId, name, ...encrypted },
        select: { id: true, name: true, createdAt: true },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('SECRET_ALREADY_EXISTS', 'Secret này đã tồn tại.');
      }
      throw err;
    }
  }

  async list(userId: string): Promise<SecretDTO[]> {
    return prisma.secret.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, createdAt: true },
    });
  }

  async remove(userId: string, name: string): Promise<void> {
    const result = await prisma.secret.deleteMany({ where: { userId, name } });
    if (result.count === 0) {
      throw new NotFoundError('Không tìm thấy secret.');
    }
  }

  // Dùng bởi Execution/WorkflowRunner để thay ${secret:<name>} trong header lúc chạy
  async resolve(userId: string, name: string): Promise<string> {
    const row = await prisma.secret.findUnique({ where: { userId_name: { userId, name } } });
    if (!row) {
      throw new NotFoundError(`Không tìm thấy secret "${name}".`);
    }
    return decryptSecret(row);
  }
}

export const secretService = new SecretService();
