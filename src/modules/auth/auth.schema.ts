import { z } from 'zod';

export const authCredentialsSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ').toLowerCase(),
  password: z.string().min(8, 'Mật khẩu phải có ít nhất 8 ký tự'),
});

export type AuthCredentialsInput = z.infer<typeof authCredentialsSchema>;
