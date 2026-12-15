import { describe, expect, it } from 'vitest';
import {
  listScheduleSlots,
  nextRunAfter,
  validateCronExpr,
  validateTimezone,
} from './schedule.cron.js';

describe('schedule cron — AC1–AC4', () => {
  it('AC1: 30 2 * * * ngày 14/3/2027 (DST spring) chạy 03:00 cùng ngày', () => {
    const next = nextRunAfter(
      '30 2 * * *',
      'America/New_York',
      new Date('2027-03-14T00:00:00.000Z'),
    );
    expect(next.toISOString()).toBe('2027-03-14T07:00:00.000Z');
  });

  it('AC2: 30 1 * * * ngày 7/11/2027 (DST fall) chỉ chạy 1 lần', () => {
    const first = nextRunAfter(
      '30 1 * * *',
      'America/New_York',
      new Date('2027-11-07T04:00:00.000Z'),
    );
    expect(first.toISOString()).toBe('2027-11-07T05:30:00.000Z');
    const second = nextRunAfter('30 1 * * *', 'America/New_York', first);
    expect(second.toISOString()).toBe('2027-11-08T06:30:00.000Z');
  });

  it('AC3: */5 ngày fall chạy cả hai lượt 01:xx', () => {
    const { slots } = listScheduleSlots(
      '*/5 * * * *',
      'America/New_York',
      new Date('2027-11-07T04:55:00.000Z'),
      new Date('2027-11-07T07:00:00.000Z'),
    );
    const hourOne = slots.filter((d) => hourInTimezone(d, 'America/New_York') === 1);
    expect(hourOne).toHaveLength(24);
    expect(slots.some((d) => d.toISOString() === '2027-11-07T05:00:00.000Z')).toBe(true);
    expect(slots.some((d) => d.toISOString() === '2027-11-07T06:00:00.000Z')).toBe(true);
  });

  it('AC3: */5 ngày spring không có lần nào 02:xx', () => {
    const { slots } = listScheduleSlots(
      '*/5 * * * *',
      'America/New_York',
      new Date('2027-03-14T05:00:00.000Z'),
      new Date('2027-03-14T08:00:00.000Z'),
    );
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.some((d) => hourInTimezone(d, 'America/New_York') === 2)).toBe(false);
  });

  it('AC4: 0 8 * * * Asia/Ho_Chi_Minh → 01:00 UTC và lần sau tính từ cron', () => {
    const next = nextRunAfter(
      '0 8 * * *',
      'Asia/Ho_Chi_Minh',
      new Date('2026-12-15T00:00:00.000Z'),
    );
    expect(next.toISOString()).toBe('2026-12-15T01:00:00.000Z');

    const afterRun = nextRunAfter(
      '0 8 * * *',
      'Asia/Ho_Chi_Minh',
      new Date('2026-12-15T01:00:05.000Z'),
    );
    expect(afterRun.toISOString()).toBe('2026-12-16T01:00:00.000Z');
  });
});

describe('schedule cron — validate và liệt kê slot', () => {
  it('chỉ chấp nhận cron 5 trường; 6 trường bị từ chối', () => {
    expect(() => validateCronExpr('*/5 * * * *')).not.toThrow();
    expect(() => validateCronExpr('0 */5 * * * *')).toThrow(/5 trường/);
    expect(() => validateCronExpr('*/5 * * *')).toThrow();
    expect(() => validateCronExpr('not a cron at all now')).toThrow();
    expect(() => validateCronExpr('0 0 31 2 *')).toThrow(/không có lần chạy/);
  });

  it('validateTimezone từ chối IANA name không hợp lệ', () => {
    expect(() => validateTimezone('Asia/Ho_Chi_Minh')).not.toThrow();
    expect(() => validateTimezone('Mars/Olympus')).toThrow();
    expect(() => validateTimezone('+07:00')).toThrow();
  });

  it('listScheduleSlots bao gồm slot đúng từ và đến, giới hạn số slot và báo truncated', () => {
    const { slots, truncated } = listScheduleSlots(
      '*/5 * * * *',
      'UTC',
      new Date('2026-12-15T10:00:00.000Z'),
      new Date('2026-12-15T10:20:00.000Z'),
    );
    expect(slots.map((d) => d.toISOString())).toEqual([
      '2026-12-15T10:00:00.000Z',
      '2026-12-15T10:05:00.000Z',
      '2026-12-15T10:10:00.000Z',
      '2026-12-15T10:15:00.000Z',
      '2026-12-15T10:20:00.000Z',
    ]);
    expect(truncated).toBe(false);

    const capped = listScheduleSlots(
      '* * * * *',
      'UTC',
      new Date('2026-12-15T10:00:00.000Z'),
      new Date('2026-12-17T10:00:00.000Z'),
    );
    expect(capped.slots).toHaveLength(1000);
    expect(capped.truncated).toBe(true);
    expect(capped.slots[capped.slots.length - 1]?.toISOString()).toBe(
      '2026-12-17T10:00:00.000Z',
    );
  });
});

function hourInTimezone(date: Date, timezone: string): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: '2-digit', hour12: false }).format(
      date,
    ),
  );
}
