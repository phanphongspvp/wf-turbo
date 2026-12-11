import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../../shared/config/env.js';

const ALGORITHM = 'aes-256-gcm';
const KEY_VERSION = 1;
const key = Buffer.from(env.SECRETS_MASTER_KEY, 'base64');

if (key.length !== 32) {
  throw new Error('SECRETS_MASTER_KEY phải là base64 của đúng 32 byte.');
}

export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  tag: string;
  keyVersion: number;
}

export function encryptSecret(plaintext: string): EncryptedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    keyVersion: KEY_VERSION,
  };
}

export function decryptSecret(secret: { ciphertext: string; iv: string; tag: string }): string {
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(secret.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(secret.tag, 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(secret.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return plaintext.toString('utf8');
}
