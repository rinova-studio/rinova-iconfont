import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';

function deriveKey(secret: string): Buffer {
  return createHash('sha256').update(`rinova-ai-key:${secret}`, 'utf8').digest();
}

export function encryptSecret(plain: string, secret: string): string {
  const key = deriveKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${authTag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(payload: string, secret: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('加密凭据格式无效');
  }
  const key = deriveKey(secret);
  const iv = Buffer.from(parts[1]!, 'base64url');
  const authTag = Buffer.from(parts[2]!, 'base64url');
  const encrypted = Buffer.from(parts[3]!, 'base64url');
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function redactSecretFromText(text: string, secret?: string | null): string {
  let result = text;
  if (secret && secret.trim().length >= 4) {
    result = result.split(secret.trim()).join('[已隐藏密钥]');
  }
  result = result.replace(/Bearer\s+[A-Za-z0-9._\-+/=]{8,}/gi, 'Bearer [已隐藏密钥]');
  result = result.replace(/\bsk-[A-Za-z0-9_\-]{8,}\b/g, '[已隐藏密钥]');
  result = result.replace(/\brin_[A-Za-z0-9_\-]{8,}\b/g, '[已隐藏密钥]');
  return result;
}
