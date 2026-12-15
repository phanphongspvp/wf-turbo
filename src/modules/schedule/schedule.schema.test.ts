import { describe, expect, it } from 'vitest';
import { createScheduleSchema, updateScheduleSchema } from './schedule.schema.js';

describe('Schedule input schemas', () => {
  it('create: misfirePolicy mặc định RUN_ONCE', () => {
    const parsed = createScheduleSchema.parse({ cronExpr: '*/5 * * * *' });
    expect(parsed).toEqual({ cronExpr: '*/5 * * * *', misfirePolicy: 'RUN_ONCE' });
  });

  it('create: từ chối cron 6 trường và cron sai cú pháp', () => {
    expect(createScheduleSchema.safeParse({ cronExpr: '0 */5 * * * *' }).success).toBe(false);
    expect(createScheduleSchema.safeParse({ cronExpr: 'bad cron' }).success).toBe(false);
  });

  it('update: chỉ nhận cronExpr / misfirePolicy / isActive', () => {
    expect(updateScheduleSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(updateScheduleSchema.safeParse({ timezone: 'UTC' }).success).toBe(false);
    expect(updateScheduleSchema.safeParse({ misfirePolicy: 'CATCH_UP' }).success).toBe(false);
  });
});
