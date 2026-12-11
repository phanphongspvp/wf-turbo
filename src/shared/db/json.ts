import type { Prisma } from '@prisma/client';

// Chuyển giá trị bất kỳ thành JSON Prisma; ném lỗi nếu không serialize được (undefined, BigInt, vòng lặp...)
export function toInputJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value));
}
