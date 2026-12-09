import type { FastifyRequest } from 'fastify';
import { UnauthorizedError } from '../../shared/errors/app-error.js';

export interface JwtPayload {
  sub: string;
  email: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: JwtPayload;
  }
}

export async function requireAuth(request: FastifyRequest): Promise<void> {
  try {
    const payload = await request.jwtVerify<JwtPayload>();
    request.authUser = payload;
  } catch {
    throw new UnauthorizedError('Token không hợp lệ hoặc đã hết hạn.');
  }
}

// Dùng trong handler đã qua requireAuth: thay cho `request.authUser!`, thiếu user thì trả 401 thay vì crash
export function getAuthUser(request: FastifyRequest): JwtPayload {
  if (!request.authUser) {
    throw new UnauthorizedError();
  }
  return request.authUser;
}
