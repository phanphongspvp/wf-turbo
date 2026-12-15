import { describe, expect, it } from 'vitest';
import { authCredentialsSchema, meUpdateSchema } from './auth.schema.js';

describe('Auth Zod Schema — chuẩn hóa và validate thông tin đăng nhập', () => {
  it('trim + lowercase email, giữ nguyên mật khẩu', () => {
    const parsed = authCredentialsSchema.parse({
      email: '  User@Example.COM ',
      password: 'password123',
    });
    expect(parsed).toEqual({ email: 'user@example.com', password: 'password123' });
  });

  it('từ chối email không hợp lệ', () => {
    const parsed = authCredentialsSchema.safeParse({ email: 'not-an-email', password: 'password123' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(['email']);
  });

  it('từ chối mật khẩu ngắn hơn 8 ký tự', () => {
    const parsed = authCredentialsSchema.safeParse({ email: 'user@example.com', password: 'short' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toBe('Mật khẩu phải có ít nhất 8 ký tự');
  });

  it('meUpdateSchema chấp nhận IANA timezone hợp lệ', () => {
    expect(meUpdateSchema.parse({ timezone: ' Asia/Ho_Chi_Minh ' })).toEqual({
      timezone: 'Asia/Ho_Chi_Minh',
    });
  });

  it('meUpdateSchema từ chối timezone sai hoặc offset', () => {
    expect(meUpdateSchema.safeParse({ timezone: 'Mars/Olympus' }).success).toBe(false);
    expect(meUpdateSchema.safeParse({ timezone: '+07:00' }).success).toBe(false);
  });
});
