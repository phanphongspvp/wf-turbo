import { buildApp } from './api.js';
import { env } from '../shared/config/env.js';
import { prisma } from '../shared/db/prisma.js';
import { dispatchOutbox } from '../shared/events/outbox.js';

// Entrypoint chạy thật: tách khỏi buildApp() để test import app mà không khởi động server
const app = buildApp();
let shuttingDown = false;

// Dispatcher outbox chạy ở process API — nơi đăng ký handler workflow.deleted (ADR-008)
const OUTBOX_INTERVAL_MS = 1_000;
const outboxTimer = setInterval(() => {
  dispatchOutbox().catch((err) => app.log.error({ err }, 'Dispatcher outbox lỗi'));
}, OUTBOX_INTERVAL_MS);
outboxTimer.unref();

// Nhận SIGTERM/SIGINT: đóng Fastify (ngừng nhận request mới, chờ request đang chạy) rồi ngắt DB
function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(outboxTimer);
  app.log.info({ signal }, 'Nhận tín hiệu dừng, đang đóng API server...');
  app
    .close()
    .then(() => prisma.$disconnect())
    .then(() => process.exit(0))
    .catch((err) => {
      app.log.error({ err }, 'Lỗi khi dừng API server');
      process.exit(1);
    });
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => shutdown(signal));
}

app
  .listen({ port: env.PORT, host: '0.0.0.0' })
  .then(() => {
    app.log.info(`API Server đang chạy tại http://localhost:${env.PORT}`);
  })
  .catch((err) => {
    app.log.error(err);
    process.exit(1);
  });
