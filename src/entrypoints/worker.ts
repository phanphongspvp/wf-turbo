import { executionUseCases } from '../modules/execution/index.js';
import { prisma } from '../shared/db/prisma.js';
import { logger as rootLogger } from '../shared/logger/logger.js';

const logger = rootLogger.child({ component: 'worker' });

const POLL_INTERVAL_MS = 1_000;
let isShuttingDown = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startWorker(): Promise<void> {
  logger.info('Đã khởi động, đang lắng nghe job PENDING từ PostgreSQL...');

  while (!isShuttingDown) {
    try {
      const processed = await executionUseCases.processNextJob();
      if (!processed) {
        await sleep(POLL_INTERVAL_MS);
      }
    } catch (err) {
      logger.error({ err }, 'Lỗi trong vòng lặp xử lý job');
      await sleep(POLL_INTERVAL_MS);
    }
  }

  await prisma.$disconnect();
  logger.info('Đã dừng an toàn.');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info({ signal }, 'Nhận tín hiệu dừng, đang hoàn tất job hiện tại...');
    isShuttingDown = true;
  });
}

startWorker().catch((err) => {
  logger.fatal({ err }, 'Fatal error');
  process.exit(1);
});
