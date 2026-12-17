import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const defaultMigrationsDir = fileURLToPath(new URL('../drizzle', import.meta.url));
export const defaultWebDistDir = fileURLToPath(new URL('../../web/dist', import.meta.url));

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  sessionSecret?: string;
  sessionTtlHours: number;
  offlineMode: boolean;
  trustProxy: boolean;
  publicOrigin?: string;
  maxUploadMb: number;
  migrationsDir: string;
  webDistDir: string;
}

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

const booleanFromEnv = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return false;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === '') {
      return false;
    }
    if (['true', '1', 'yes', 'on'].includes(normalized)) {
      return true;
    }
    if (['false', '0', 'no', 'off'].includes(normalized)) {
      return false;
    }
    return normalized;
  }
  return value;
}, z.boolean());

const envSchema = z.object({
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).default(3000)),
  HOST: z.preprocess(emptyToUndefined, z.string().min(1).default('0.0.0.0')),
  DATA_DIR: z.preprocess(emptyToUndefined, z.string().min(1).default('./data')),
  SESSION_SECRET: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  SESSION_TTL_HOURS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).default(168)),
  OFFLINE_MODE: booleanFromEnv,
  TRUST_PROXY: booleanFromEnv,
  PUBLIC_ORIGIN: z.preprocess(emptyToUndefined, z.string().url().optional()),
  MAX_UPLOAD_MB: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).default(50)),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`环境变量配置无效: ${detail}`);
  }

  const data = parsed.data;
  return {
    port: data.PORT,
    host: data.HOST,
    dataDir: path.resolve(data.DATA_DIR),
    sessionSecret: data.SESSION_SECRET,
    sessionTtlHours: data.SESSION_TTL_HOURS,
    offlineMode: data.OFFLINE_MODE,
    trustProxy: data.TRUST_PROXY,
    publicOrigin: data.PUBLIC_ORIGIN,
    maxUploadMb: data.MAX_UPLOAD_MB,
    migrationsDir: defaultMigrationsDir,
    webDistDir: defaultWebDistDir,
  };
}
