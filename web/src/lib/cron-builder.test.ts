import { describe, expect, it } from 'vitest';
import { buildCron, defaultCronDraft, describeCron, parseCron } from './cron-builder';

describe('cron-builder', () => {
  it('buildCron sinh cron cho từng kiểu lặp', () => {
    expect(buildCron({ ...defaultCronDraft, mode: 'minutes', minutesInterval: 1 })).toBe('* * * * *');
    expect(buildCron({ ...defaultCronDraft, mode: 'minutes', minutesInterval: 5 })).toBe('*/5 * * * *');
    expect(buildCron({ ...defaultCronDraft, mode: 'hourly', minute: 15 })).toBe('15 * * * *');
    expect(buildCron({ ...defaultCronDraft, mode: 'hours', hoursInterval: 2, minute: 30 })).toBe('30 */2 * * *');
    expect(buildCron({ ...defaultCronDraft, mode: 'daily', hour: 8, minute: 0 })).toBe('0 8 * * *');
    expect(
      buildCron({ ...defaultCronDraft, mode: 'weekly', weekdays: [1, 3, 5], hour: 8, minute: 30 }),
    ).toBe('30 8 * * 1,3,5');
    expect(
      buildCron({ ...defaultCronDraft, mode: 'monthly', dayOfMonth: 1, hour: 0, minute: 0 }),
    ).toBe('0 0 1 * *');
    expect(buildCron({ ...defaultCronDraft, mode: 'advanced', advanced: ' 0 9 * * 1-5 ' })).toBe(
      '0 9 * * 1-5',
    );
  });

  it('parseCron dịch ngược các cron đơn giản về đúng kiểu', () => {
    expect(parseCron('* * * * *')).toMatchObject({ mode: 'minutes', minutesInterval: 1 });
    expect(parseCron('*/5 * * * *')).toMatchObject({ mode: 'minutes', minutesInterval: 5 });
    expect(parseCron('15 * * * *')).toMatchObject({ mode: 'hourly', minute: 15 });
    expect(parseCron('30 */2 * * *')).toMatchObject({ mode: 'hours', hoursInterval: 2, minute: 30 });
    expect(parseCron('0 8 * * *')).toMatchObject({ mode: 'daily', hour: 8, minute: 0 });
    expect(parseCron('30 8 * * 1,3,5')).toMatchObject({
      mode: 'weekly',
      weekdays: [1, 3, 5],
      hour: 8,
      minute: 30,
    });
    expect(parseCron('0 0 1 * *')).toMatchObject({ mode: 'monthly', dayOfMonth: 1, hour: 0, minute: 0 });
  });

  it('parseCron chuẩn hóa tương đương và từ chối giá trị ngoài miền', () => {
    expect(parseCron('*/1 * * * *')).toMatchObject({ mode: 'minutes', minutesInterval: 1 });
    expect(parseCron(' 0 8 * * * ')).toMatchObject({ mode: 'daily', hour: 8, minute: 0 });
    expect(parseCron('0 8 * * 7')).toMatchObject({ mode: 'weekly', weekdays: [0] });
    expect(parseCron('0 0 31 * *')).toMatchObject({ mode: 'monthly', dayOfMonth: 31 });
    for (const invalid of ['0 8 * *', '60 8 * * *', '0 24 * * *', '0 8 32 * *']) {
      expect(parseCron(invalid)).toMatchObject({ mode: 'advanced', advanced: invalid });
    }
  });

  it('parseCron cron phức tạp không dịch được → Nâng cao giữ nguyên chuỗi', () => {
    expect(parseCron('15,45 * * * *')).toMatchObject({
      mode: 'advanced',
      advanced: '15,45 * * * *',
    });
    expect(parseCron('0 8 * * 1-5')).toMatchObject({
      mode: 'advanced',
      advanced: '0 8 * * 1-5',
    });
  });

  it('roundtrip build → parse giữ nguyên lịch', () => {
    const drafts = [
      { ...defaultCronDraft, mode: 'minutes' as const, minutesInterval: 10 },
      { ...defaultCronDraft, mode: 'hourly' as const, minute: 45 },
      { ...defaultCronDraft, mode: 'hours' as const, hoursInterval: 6, minute: 5 },
      { ...defaultCronDraft, mode: 'daily' as const, hour: 22, minute: 15 },
      { ...defaultCronDraft, mode: 'weekly' as const, weekdays: [0, 6], hour: 9, minute: 0 },
      { ...defaultCronDraft, mode: 'monthly' as const, dayOfMonth: 15, hour: 12, minute: 30 },
    ];
    for (const draft of drafts) {
      const parsed = parseCron(buildCron(draft));
      expect(buildCron(parsed)).toBe(buildCron(draft));
    }
  });

  it('describeCron mô tả dễ hiểu', () => {
    expect(describeCron({ ...defaultCronDraft, mode: 'minutes', minutesInterval: 1 })).toBe('Mỗi phút');
    expect(describeCron({ ...defaultCronDraft, mode: 'minutes', minutesInterval: 5 })).toBe('Mỗi 5 phút');
    expect(describeCron({ ...defaultCronDraft, mode: 'hourly', minute: 15 })).toBe('Mỗi giờ vào phút 15');
    expect(describeCron({ ...defaultCronDraft, mode: 'hours', hoursInterval: 2, minute: 0 })).toBe(
      'Mỗi 2 giờ vào phút 0',
    );
    expect(describeCron({ ...defaultCronDraft, mode: 'daily', hour: 8, minute: 0 })).toBe(
      'Hằng ngày lúc 08:00',
    );
    expect(
      describeCron({ ...defaultCronDraft, mode: 'weekly', weekdays: [1, 3], hour: 8, minute: 30 }),
    ).toBe('Hằng tuần vào T2, T4 lúc 08:30');
    expect(
      describeCron({ ...defaultCronDraft, mode: 'monthly', dayOfMonth: 1, hour: 0, minute: 0 }),
    ).toBe('Hằng tháng vào ngày 1 lúc 00:00');
    expect(describeCron({ ...defaultCronDraft, mode: 'advanced', advanced: '0 8 * * 1-5' })).toBe(
      'Cron tùy chỉnh',
    );
    expect(describeCron({ ...defaultCronDraft, mode: 'weekly', weekdays: [] })).toBe(
      'Hằng tuần (chưa chọn thứ)',
    );
  });
});
