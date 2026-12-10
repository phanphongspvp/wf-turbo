import { executionUseCases } from '../modules/execution/index.js';
import { prisma } from '../shared/db/prisma.js';
import { logger as rootLogger } from '../shared/logger/logger.js';

const logger = rootLogger.child({ component: 'worker' });

const POLL_INTERVAL_MS = 1_000;
// ADR-004: chờ job đang chạy tối đa 3s rồi abort và trả về PENDING (dưới 10s của docker stop)
const SHUTDOWN_DRAIN_MS = 3_000;

// Nhận SIGTERM/SIGINT: ngừng claim job mới, đánh thức vòng poll đang ngủ
const shutdown = new AbortController();
// Hết thời gian drain: abort job đang chạy để release
const drainExpired = new AbortController();

// Ngủ giữa hai lần poll; kết thúc sớm khi shutdown
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

async function startWorker(): Promise<void> {
  logger.info('Đã khởi động, đang lắng nghe job PENDING từ PostgreSQL...');

  while (!shutdown.signal.aborted) {
    try {
      const processed = await executionUseCases.processNextJob(drainExpired.signal);
      if (!processed) {
        await sleep(POLL_INTERVAL_MS, shutdown.signal);
      }
    } catch (err) {
      logger.error({ err }, 'Lỗi trong vòng lặp xử lý job');
      await sleep(POLL_INTERVAL_MS, shutdown.signal);
    }
  }

  await prisma.$disconnect();
  logger.info('Đã dừng an toàn.');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    // Tín hiệu lần 2 (vd: Ctrl+C lần nữa): vẫn chờ trình tự đang chạy, đã có deadline
    if (shutdown.signal.aborted) return;
    logger.info(
      { signal, drainMs: SHUTDOWN_DRAIN_MS },
      'Nhận tín hiệu dừng, chờ job hiện tại rồi trả về hàng đợi nếu quá hạn...',
    );
    shutdown.abort();
    setTimeout(() => drainExpired.abort(), SHUTDOWN_DRAIN_MS).unref();
  });
}

startWorker().catch((err) => {
  logger.fatal({ err }, 'Fatal error');
  process.exit(1);
});
