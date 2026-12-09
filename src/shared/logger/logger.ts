import { pino } from 'pino';
import { env } from '../config/env.js';

// Logger cấu trúc (JSON) dùng chung cho tiến trình không có Fastify (worker, event bus)
export const logger = pino({ level: env.LOG_LEVEL });
