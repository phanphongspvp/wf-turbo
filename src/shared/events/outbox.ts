import type { Prisma } from '@prisma/client';
import { toInputJson } from '../db/json.js';
import { prisma } from '../db/prisma.js';
import { logger } from '../logger/logger.js';
import { eventBus } from './event-bus.js';

const MAX_ATTEMPTS = 10;
const BATCH_SIZE = 50;

/**
 * Ghi event vào outbox TRONG CÙNG transaction với thay đổi trạng thái (ADR-008).
 * Event không thể "mất" nếu process chết sau commit mà trước khi publish.
 */
export async function enqueueEvent(
  tx: Prisma.TransactionClient,
  topic: string,
  payload: unknown,
): Promise<void> {
  await tx.eventOutbox.create({ data: { topic, payload: toInputJson(payload) } });
}

let dispatching = false;

/**
 * Dispatcher chạy ở process API (nơi đăng ký handler): publish at-least-once rồi đánh processed.
 * Lỗi khi publish → tăng attempts để lần sau thử lại; quá MAX_ATTEMPTS thì bỏ qua (DLQ đơn giản).
 */
export async function dispatchOutbox(): Promise<number> {
  if (dispatching) return 0;
  dispatching = true;
  try {
    const rows = await prisma.eventOutbox.findMany({
      where: { processedAt: null, attempts: { lt: MAX_ATTEMPTS } },
      orderBy: { id: 'asc' },
      take: BATCH_SIZE,
      select: { id: true, topic: true, payload: true },
    });

    let dispatched = 0;
    for (const row of rows) {
      try {
        eventBus.emit(row.topic, row.payload);
        await prisma.eventOutbox.update({
          where: { id: row.id },
          data: { processedAt: new Date() },
        });
        dispatched += 1;
      } catch (err) {
        logger.error(
          { err, topic: row.topic, outboxId: String(row.id) },
          'Không publish được event từ outbox',
        );
        await prisma.eventOutbox.update({
          where: { id: row.id },
          data: { attempts: { increment: 1 } },
        });
      }
    }
    return dispatched;
  } finally {
    dispatching = false;
  }
}
