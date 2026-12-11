import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../db/prisma.js';
import { eventBus } from './event-bus.js';
import { dispatchOutbox, enqueueEvent } from './outbox.js';

describe('event outbox (ADR-008)', () => {
  const received: unknown[] = [];

  eventBus.on<{ value: number }>('test.outbox', (payload) => {
    received.push(payload);
  });

  afterAll(async () => {
    await prisma.eventOutbox.deleteMany({ where: { topic: 'test.outbox' } });
    await prisma.$disconnect();
  });

  it('enqueue trong transaction → dispatch publish và đánh processed', async () => {
    await prisma.$transaction((tx) => enqueueEvent(tx, 'test.outbox', { value: 42 }));
    const before = await prisma.eventOutbox.findFirstOrThrow({ where: { topic: 'test.outbox' } });
    expect(before.processedAt).toBeNull();

    const count = await dispatchOutbox();

    expect(count).toBeGreaterThanOrEqual(1);
    expect(received).toContainEqual({ value: 42 });
    const after = await prisma.eventOutbox.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.processedAt).not.toBeNull();
  });
});
