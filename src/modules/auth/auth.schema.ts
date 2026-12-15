import { z } from 'zod';

export const authCredentialsSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ').toLowerCase(),
  password: z.string().min(8, 'Mật khẩu phải có ít nhất 8 ký tự'),
});

export type AuthCredentialsInput = z.infer<typeof authCredentialsSchema>;

function isValidTimezone(timezone: string): boolean {
  if (timezone.startsWith('+') || timezone.startsWith('-')) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export const meUpdateSchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1, 'Timezone không được để trống')
    .max(64, 'Timezone quá dài')
    .refine(isValidTimezone, 'Timezone phải là IANA name hợp lệ'),
});

export type MeUpdateInput = z.infer<typeof meUpdateSchema>;
