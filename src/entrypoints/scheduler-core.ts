import type { Prisma } from '@prisma/client';
import { NotFoundError } from '../shared/errors/app-error.js';
import { prisma } from '../shared/db/prisma.js';
import { logger as rootLogger } from '../shared/logger/logger.js';
import { scheduledExecutionUseCase } from '../modules/execution/index.js';
import {
  listScheduleSlots,
  nextRunAfter,
  scheduleService,
  type DueScheduleDTO,
} from '../modules/schedule/index.js';
import { workflowService } from '../modules/workflow/index.js';

const SCHEDULER_LOCK_KEY = 918_273_645;
const MISFIRE_THRESHOLD_MS = 5 * 60 * 1000;
const MAX_DUE_PER_TICK = 50;
const TRANSACTION_TIMEOUT_MS = 30_000;
const TRANSACTION_MAX_WAIT_MS = 5_000;
const FORBID_REASON =
  'Bỏ qua lần hẹn do workflow đang có execution chạy (concurrency policy FORBID)';

export interface SchedulerTickStats {
  locked: boolean;
  dueCount: number;
  executionsCreated: number;
  skippedCreated: number;
  schedulesAdvanced: number;
  schedulesDeactivated: number;
}

function emptyStats(): SchedulerTickStats {
  return {
    locked: false,
    dueCount: 0,
    executionsCreated: 0,
    skippedCreated: 0,
    schedulesAdvanced: 0,
    schedulesDeactivated: 0,
  };
}

async function tryLock(tx: Prisma.TransactionClient): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ locked: boolean }>>`
    SELECT pg_try_advisory_xact_lock(${SCHEDULER_LOCK_KEY}::bigint) AS locked
  `;
  return rows[0]?.locked === true;
}

function formatClock(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

function formatDay(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    day: '2-digit',
    month: '2-digit',
  }).format(date);
}

function buildSkipReason(slots: Date[], timezone: string, truncated: boolean): string {
  const first = slots[0];
  const last = slots[slots.length - 1];
  if (!first || !last) return 'Bỏ qua lần hẹn do scheduler không hoạt động';
  const count = truncated ? `hơn ${slots.length} lần hẹn` : `${slots.length} lần hẹn`;
  const range = `${formatClock(first, timezone)}–${formatClock(last, timezone)} ${formatDay(last, timezone)}`;
  return `Bỏ qua ${count} (${range}) do scheduler không hoạt động`;
}

async function recordSkippedGroup(
  schedule: DueScheduleDTO,
  slots: Date[],
  reason: string,
  stats: SchedulerTickStats,
): Promise<void> {
  const last = slots[slots.length - 1];
  if (!last) return;
  const outcome = await scheduledExecutionUseCase.recordSkipped({
    workflowId: schedule.workflowId,
    scheduleId: schedule.id,
    scheduledAt: last,
    reason,
  });
  if (outcome === 'CREATED') stats.skippedCreated += 1;
}

async function runSlot(
  schedule: DueScheduleDTO,
  slot: Date,
  stats: SchedulerTickStats,
): Promise<void> {
  const outcome = await scheduledExecutionUseCase.createExecution({
    workflowId: schedule.workflowId,
    scheduleId: schedule.id,
    scheduledAt: slot,
  });
  if (outcome === 'CREATED') {
    stats.executionsCreated += 1;
    return;
  }
  if (outcome === 'FORBIDDEN_BY_POLICY') {
    const skipped = await scheduledExecutionUseCase.recordSkipped({
      workflowId: schedule.workflowId,
      scheduleId: schedule.id,
      scheduledAt: slot,
      reason: FORBID_REASON,
    });
    if (skipped === 'CREATED') stats.skippedCreated += 1;
  }
}

async function advanceSchedule(
  schedule: DueScheduleDTO,
  now: Date,
  stats: SchedulerTickStats,
): Promise<void> {
  const nextRunAt = nextRunAfter(schedule.cronExpr, schedule.timezone, now);
  await scheduleService.advance(schedule.id, nextRunAt, now);
  stats.schedulesAdvanced += 1;
}

async function processSchedule(
  schedule: DueScheduleDTO,
  now: Date,
  stats: SchedulerTickStats,
): Promise<void> {
  const workflow = await workflowService.getDefinition(schedule.workflowId);
  if (!workflow.isActive) {
    await advanceSchedule(schedule, now, stats);
    return;
  }

  const { slots, truncated } = listScheduleSlots(
    schedule.cronExpr,
    schedule.timezone,
    schedule.nextRunAt,
    now,
  );
  if (slots.length === 0) {
    await advanceSchedule(schedule, now, stats);
    return;
  }

  const latest = slots[slots.length - 1];
  if (!latest) return;
  const older = slots.slice(0, -1);
  const latestOverdue = now.getTime() - latest.getTime() > MISFIRE_THRESHOLD_MS;
  const scheduleOverdue = now.getTime() - schedule.nextRunAt.getTime() > MISFIRE_THRESHOLD_MS;
  const skipAll =
    schedule.misfirePolicy === 'SKIP' && (latestOverdue || scheduleOverdue);

  if (skipAll) {
    await recordSkippedGroup(
      schedule,
      slots,
      buildSkipReason(slots, schedule.timezone, truncated),
      stats,
    );
  } else {
    await runSlot(schedule, latest, stats);
    if (older.length > 0) {
      await recordSkippedGroup(
        schedule,
        older,
        buildSkipReason(older, schedule.timezone, truncated),
        stats,
      );
    }
  }
  await advanceSchedule(schedule, now, stats);
}

export async function runSchedulerTick(now = new Date()): Promise<SchedulerTickStats> {
  const stats = emptyStats();
  const logger = rootLogger.child({ component: 'scheduler' });

  await prisma.$transaction(
    async (tx) => {
      if (!(await tryLock(tx))) return;
      stats.locked = true;
      const due = await scheduleService.findDue(now, MAX_DUE_PER_TICK);
      stats.dueCount = due.length;
      for (const schedule of due) {
        try {
          await processSchedule(schedule, now, stats);
        } catch (err) {
          if (err instanceof NotFoundError) {
            await scheduleService.deactivate(schedule.id);
            stats.schedulesDeactivated += 1;
            continue;
          }
          logger.error({ err, scheduleId: schedule.id }, 'Lỗi xử lý lịch');
        }
      }
    },
    { timeout: TRANSACTION_TIMEOUT_MS, maxWait: TRANSACTION_MAX_WAIT_MS },
  );
  return stats;
}
