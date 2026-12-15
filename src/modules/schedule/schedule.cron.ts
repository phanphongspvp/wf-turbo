import { Cron } from 'croner';

const DEFAULT_SLOT_LIMIT = 1000;

function createCron(cronExpr: string, timezone?: string): Cron {
  return new Cron(cronExpr.trim(), {
    paused: true,
    mode: '5-part',
    ...(timezone ? { timezone } : {}),
  });
}

export function validateCronExpr(cronExpr: string): void {
  const normalized = cronExpr.trim();
  if (normalized.split(/\s+/).length !== 5) {
    throw new Error('Cron phải có đúng 5 trường');
  }
  try {
    createCron(normalized);
  } catch {
    throw new Error('Cron không hợp lệ');
  }
}

export function validateTimezone(timezone: string): void {
  if (timezone.startsWith('+') || timezone.startsWith('-')) {
    throw new Error('Timezone phải là IANA name hợp lệ');
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
  } catch {
    throw new Error('Timezone phải là IANA name hợp lệ');
  }
}

export function nextRunAfter(cronExpr: string, timezone: string, after: Date): Date {
  validateCronExpr(cronExpr);
  validateTimezone(timezone);
  const next = createCron(cronExpr, timezone).nextRun(after);
  if (!next) {
    throw new Error('Cron không có lần chạy kế tiếp');
  }
  return next;
}

export interface ScheduleSlots {
  slots: Date[];
  truncated: boolean;
}

export function listScheduleSlots(
  cronExpr: string,
  timezone: string,
  from: Date,
  to: Date,
): ScheduleSlots {
  if (from.getTime() > to.getTime()) {
    return { slots: [], truncated: false };
  }
  validateCronExpr(cronExpr);
  validateTimezone(timezone);
  const cron = createCron(cronExpr, timezone);
  const inclusiveFrom = new Date(from.getTime() - 1);
  const runs = cron
    .nextRuns(DEFAULT_SLOT_LIMIT + 1, inclusiveFrom)
    .filter((d) => d.getTime() <= to.getTime());
  const truncated = runs.length > DEFAULT_SLOT_LIMIT;
  return {
    slots: truncated ? runs.slice(0, DEFAULT_SLOT_LIMIT) : runs,
    truncated,
  };
}
