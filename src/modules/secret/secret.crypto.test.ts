import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from './secret.crypto.js';
import { secretInputSchema } from './secret.schema.js';

describe('secret crypto (ADR-006)', () => {
  it('mã hóa rồi giải mã trả lại đúng plaintext, ciphertext không chứa plaintext', () => {
    const encrypted = encryptSecret('sk_live_super_secret');
    expect(encrypted.ciphertext).not.toContain('sk_live_super_secret');
    expect(decryptSecret(encrypted)).toBe('sk_live_super_secret');
  });

  it('IV ngẫu nhiên: hai lần mã hóa cùng plaintext cho ciphertext/IV khác nhau', () => {
    const a = encryptSecret('same');
    const b = encryptSecret('same');
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('tag bị sửa → giải mã thất bại (GCM integrity)', () => {
    const encrypted = encryptSecret('value');
    expect(() =>
      decryptSecret({ ...encrypted, tag: Buffer.alloc(16).toString('base64') }),
    ).toThrow();
  });

  it('secretInputSchema chỉ nhận tên hợp lệ và value không rỗng', () => {
    expect(secretInputSchema.safeParse({ name: 'stripe_key-1', value: 'x' }).success).toBe(true);
    expect(secretInputSchema.safeParse({ name: 'bad name!', value: 'x' }).success).toBe(false);
    expect(secretInputSchema.safeParse({ name: 'ok', value: '' }).success).toBe(false);
  });
});
