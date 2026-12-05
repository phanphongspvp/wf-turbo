import { executionUseCases } from '../modules/execution/index.js';
import { prisma } from '../shared/db/prisma.js';

const POLL_INTERVAL_MS = 1_000;
let isShuttingDown = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startWorker(): Promise<void> {
  console.log('[Worker] Đã khởi động, đang lắng nghe job PENDING từ PostgreSQL...');

  while (!isShuttingDown) {
    try {
      const processed = await executionUseCases.processNextJob();
      if (!processed) {
        await sleep(POLL_INTERVAL_MS);
      }
    } catch (err) {
      console.error('[Worker] Lỗi trong vòng lặp xử lý job:', err);
      await sleep(POLL_INTERVAL_MS);
    }
  }

  await prisma.$disconnect();
  console.log('[Worker] Đã dừng an toàn.');
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`[Worker] Nhận tín hiệu ${signal}, đang hoàn tất job hiện tại...`);
    isShuttingDown = true;
  });
}

startWorker().catch((err) => {
  console.error('[Worker] Fatal error:', err);
  process.exit(1);
});
