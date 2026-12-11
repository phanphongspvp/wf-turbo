import { z } from 'zod';

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Tên secret không được để trống')
  .max(80)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Tên secret chỉ gồm chữ, số, gạch dưới hoặc gạch ngang');

export const secretInputSchema = z.object({
  name: nameSchema,
  value: z.string().min(1, 'Secret không được để trống').max(10_000),
});

export const secretNameParamSchema = z.object({ name: nameSchema });
