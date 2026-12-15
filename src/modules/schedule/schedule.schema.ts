import { z } from 'zod';
import { validateCronExpr } from './schedule.cron.js';

function isValidCron(value: string): boolean {
  try {
    validateCronExpr(value);
    return true;
  } catch {
    return false;
  }
}

const cronExprSchema = z
  .string()
  .trim()
  .min(1, 'Cron không được để trống')
  .max(100, 'Cron quá dài')
  .refine(isValidCron, 'Cron phải đúng 5 trường và hợp lệ');

const misfirePolicySchema = z.enum(['SKIP', 'RUN_ONCE']);

export const createScheduleSchema = z
  .object({
    cronExpr: cronExprSchema,
    misfirePolicy: misfirePolicySchema.optional().default('RUN_ONCE'),
  })
  .strict();

export const updateScheduleSchema = z
  .object({
    cronExpr: cronExprSchema.optional(),
    misfirePolicy: misfirePolicySchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export type CreateScheduleInput = z.infer<typeof createScheduleSchema>;
export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;
export type MisfirePolicy = z.infer<typeof misfirePolicySchema>;
