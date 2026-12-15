import fastifyJwt from '@fastify/jwt';
import fastifyRateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { authRoutes } from '../modules/auth/index.js';
import { executionRoutes } from '../modules/execution/index.js';
// Đăng ký listener workflow.deleted + route schedule của module Schedule (composition root)
import { scheduleRoutes } from '../modules/schedule/index.js';
import { secretRoutes } from '../modules/secret/index.js';
import { workflowRoutes } from '../modules/workflow/index.js';
import { env } from '../shared/config/env.js';
import { AppError } from '../shared/errors/app-error.js';
import { loggerConfig } from '../shared/logger/logger.js';

export function buildApp() {
  const app = Fastify({
    logger: loggerConfig,
  });

  app.register(fastifyJwt, { secret: env.JWT_SECRET, sign: { expiresIn: env.JWT_EXPIRES_IN } });

  // Rate limit chống brute-force: bật theo từng route (config.rateLimit), mặc định tắt
  app.register(fastifyRateLimit, {
    global: false,
    // Plugin ném giá trị trả về vào error handler → dùng AppError để giữ khuôn lỗi chuẩn
    errorResponseBuilder: (_request, context) =>
      new AppError(429, 'RATE_LIMITED', `Quá nhiều yêu cầu. Vui lòng thử lại sau ${context.after}.`),
  });

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  app.get('/health', async () => ({ status: 'ok' }));

  app.register(
    async (v1) => {
      await v1.register(authRoutes);
      await v1.register(workflowRoutes);
      await v1.register(executionRoutes);
      await v1.register(scheduleRoutes);
      await v1.register(secretRoutes);
    },
    { prefix: '/api/v1' },
  );

  return app;
}

// Chuẩn hóa mọi lỗi về khuôn { error: { code, message, details?, requestId } } (docs/api/error-convention.md)
function errorHandler(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  const requestId = request.id;

  if (error instanceof ZodError) {
    return reply.status(400).send({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu đầu vào không hợp lệ.',
        details: error.issues.map((i) => ({
          field: i.path.join('.') || 'body',
          reason: i.message,
        })),
        requestId,
      },
    });
  }

  if (error instanceof AppError) {
    return reply.status(error.statusCode).send({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
        requestId,
      },
    });
  }

  // Lỗi 4xx do Fastify sinh ra (JSON hỏng, sai Content-Type, body quá lớn...): giữ status, đưa về khuôn chuẩn
  const statusCode = error.statusCode;
  if (statusCode && statusCode >= 400 && statusCode < 500) {
    return reply.status(statusCode).send({
      error: {
        code: statusCode === 400 ? 'VALIDATION_ERROR' : 'BAD_REQUEST',
        message: statusCode === 400 ? 'Dữ liệu đầu vào không hợp lệ.' : 'Yêu cầu không hợp lệ.',
        requestId,
      },
    });
  }

  request.log.error({ err: error }, 'Unhandled error');
  return reply.status(500).send({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
      requestId,
    },
  });
}

function notFoundHandler(request: FastifyRequest, reply: FastifyReply) {
  return reply.status(404).send({
    error: {
      code: 'RESOURCE_NOT_FOUND',
      message: 'Không tìm thấy endpoint.',
      requestId: request.id,
    },
  });
}
