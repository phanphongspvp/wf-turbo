import { pino } from 'pino';
import { env } from '../config/env.js';

// Một cấu hình logger dùng chung cho Fastify (api/server) và tiến trình thuần (worker, event bus)
export const loggerConfig = { level: env.LOG_LEVEL };
export const logger = pino(loggerConfig);
