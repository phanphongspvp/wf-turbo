import { z } from 'zod';

// Nạp .env cục bộ khi phát triển; production dùng biến môi trường thật (không có file thì bỏ qua)
try {
  process.loadEnvFile();
} catch {
  // Không có .env — chỉ dùng process.env
}

// Fail-fast: thiếu hoặc sai cấu hình thì dừng ngay, không chạy với giá trị mặc định nguy hiểm
const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET phải có ít nhất 32 ký tự'),
  // #3: access token luôn có hạn; chưa có refresh token nên để ngắn và cấu hình được
  JWT_EXPIRES_IN: z.string().min(1).default('1h'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL không được để trống'),
  // ADR-006: khóa mã hóa secret (AES-256-GCM), base64 của đúng 32 byte
  SECRETS_MASTER_KEY: z
    .string()
    .refine(
      (value) => Buffer.from(value, 'base64').length === 32,
      'SECRETS_MASTER_KEY phải là base64 của 32 byte',
    ),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
  process.stderr.write(['✖ Cấu hình môi trường không hợp lệ:', ...issues].join('\n') + '\n');
  process.exit(1);
}

export const env = parsed.data;
