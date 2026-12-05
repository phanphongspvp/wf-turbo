import bcrypt from 'bcryptjs';
import { prisma } from '../../shared/db/prisma.js';
import { ConflictError, UnauthorizedError } from '../../shared/errors/app-error.js';
import type { AuthCredentialsInput } from './auth.schema.js';

export interface AuthUserDTO {
  id: string;
  email: string;
  createdAt: Date;
}

export class AuthService {
  async register(input: AuthCredentialsInput): Promise<AuthUserDTO> {
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new ConflictError('EMAIL_ALREADY_EXISTS', 'Email đã được sử dụng.');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const user = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
      },
      select: { id: true, email: true, createdAt: true },
    });

    return user;
  }

  async verifyCredentials(input: AuthCredentialsInput): Promise<AuthUserDTO> {
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    if (!user) {
      throw new UnauthorizedError('Email hoặc mật khẩu không đúng.');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Email hoặc mật khẩu không đúng.');
    }

    return { id: user.id, email: user.email, createdAt: user.createdAt };
  }
}

export const authService = new AuthService();
