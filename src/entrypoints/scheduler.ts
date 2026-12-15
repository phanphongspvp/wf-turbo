import { prisma } from '../shared/db/prisma.js';
import { logger as rootLogger } from '../shared/logger/logger.js';
import { runSchedulerTick } from './scheduler-core.js';

const logger = rootLogger.child({ component: 'scheduler-process' });
const POLL_INTERVAL_MS = 5_000;
const shutdown = new AbortController();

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

async function startScheduler(): Promise<void> {
  logger.info('Scheduler đã khởi động, quét lịch mỗi 5 giây...');
  while (!shutdown.signal.aborted) {
    try {
      const stats = await runSchedulerTick(new Date());
      logger.info(stats, 'Kết thúc vòng quét lịch');
    } catch (err) {
      logger.error({ err }, 'Lỗi trong vòng quét lịch');
    }
    if (shutdown.signal.aborted) break;
    await sleep(POLL_INTERVAL_MS, shutdown.signal);
  }
  await prisma.$disconnect();
  logger.info('Đã dừng scheduler an toàn.');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (shutdown.signal.aborted) return;
    logger.info({ signal }, 'Nhận tín hiệu dừng, chờ hoàn tất vòng quét hiện tại...');
    shutdown.abort();
  });
}

startScheduler().catch((err) => {
  logger.fatal({ err }, 'Fatal error');
  process.exit(1);
});
