import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '../../shared/db/prisma.js';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../shared/errors/app-error.js';
import type { AuthCredentialsInput } from './auth.schema.js';

export interface AuthUserDTO {
  id: string;
  email: string;
  createdAt: Date;
}

export interface MeDTO {
  id: string;
  email: string;
  timezone: string;
}

const meSelect = { id: true, email: true, timezone: true } as const;

// bcrypt hash của một mật khẩu ngẫu nhiên cố định: dùng để tiêu tốn cùng thời gian khi
// email không tồn tại, tránh lộ email qua chênh lệch thời gian phản hồi.
const DUMMY_PASSWORD_HASH = '$2b$10$lFeJ9BQkHEP966Jaf8bkxeW.Vyy.CZJkocKJFBlBJwLntjjAXWE12';

class AuthService {
  async register(input: AuthCredentialsInput): Promise<AuthUserDTO> {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ConflictError('EMAIL_ALREADY_EXISTS', 'Email đã được sử dụng.');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    try {
      return await prisma.user.create({
        data: {
          email: input.email,
          passwordHash,
        },
        select: { id: true, email: true, createdAt: true },
      });
    } catch (err) {
      // Race: request song song cùng email đã insert trước khi request này kịp insert
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('EMAIL_ALREADY_EXISTS', 'Email đã được sử dụng.');
      }
      throw err;
    }
  }

  async verifyCredentials(input: AuthCredentialsInput): Promise<AuthUserDTO> {
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    if (!user) {
      // So sánh với hash giả để thời gian phản hồi không tiết lộ email có tồn tại hay không
      await bcrypt.compare(input.password, DUMMY_PASSWORD_HASH);
      throw new UnauthorizedError('Email hoặc mật khẩu không đúng.');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Email hoặc mật khẩu không đúng.');
    }

    return { id: user.id, email: user.email, createdAt: user.createdAt };
  }

  async getMe(userId: string): Promise<MeDTO> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: meSelect });
    if (!user) {
      throw new NotFoundError('Không tìm thấy người dùng.');
    }
    return user;
  }

  async updateTimezone(userId: string, timezone: string): Promise<MeDTO> {
    try {
      return await prisma.user.update({
        where: { id: userId },
        data: { timezone },
        select: meSelect,
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        throw new NotFoundError('Không tìm thấy người dùng.');
      }
      throw err;
    }
  }

  async getUserTimezone(userId: string): Promise<string> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { timezone: true },
    });
    if (!user) {
      throw new NotFoundError('Không tìm thấy người dùng.');
    }
    return user.timezone;
  }
}

export const authService = new AuthService();

export function getUserTimezone(userId: string): Promise<string> {
  return authService.getUserTimezone(userId);
}
