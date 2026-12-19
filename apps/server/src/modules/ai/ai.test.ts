import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AiConfigSummary, AiStatusResponse } from '@rinova/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadConfig } from '../../config.js';
import { openSqliteDatabase, type SqliteDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { decryptSecret, encryptSecret, redactSecretFromText } from './crypto.js';
import {
  hasDangerousMarkup,
  isOffTopicIconPrompt,
  parseCandidatesFromModelOutput,
  validateAndRepairAiSvg,
} from './validator.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let memberCookie: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-ai-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  app = buildApp({ config: loadConfig({ DATA_DIR: dataDir }), sqlite, logger: false });
  await app.ready();

  const setup = await app.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
  });
  adminCookie = getSessionCookie(setup);

  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { cookie: adminCookie },
    payload: { username: 'member1', displayName: '成员一' },
  });
  const tempPassword = (created.json() as { temporaryPassword: string }).temporaryPassword;
  const login = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'member1', password: tempPassword },
  });
  memberCookie = getSessionCookie(login);
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('AI crypto & SVG validator', () => {
  it('encrypts, decrypts, and redacts API keys cleanly', () => {
    const secret = 'server-session-secret-key';
    const rawKey = 'sk-test-1234567890abcdef';
    const encrypted = encryptSecret(rawKey, secret);
    expect(encrypted).not.toContain(rawKey);
    expect(decryptSecret(encrypted, secret)).toBe(rawKey);
    expect(redactSecretFromText(`Upstream failed with ${rawKey} and Bearer tok_123456789`, rawKey)).not.toContain(rawKey);
  });

  it('rejects off-topic prompts and dangerous SVG payloads, while accepting clean 24x24 icons', () => {
    expect(isOffTopicIconPrompt('帮我写一篇季度工作周报')).toBe(true);
    expect(isOffTopicIconPrompt('搜索放大镜线性图标')).toBe(false);

    expect(hasDangerousMarkup('<svg><script>alert(1)</script></svg>')).toBe(true);
    expect(() =>
      validateAndRepairAiSvg('<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0"/></svg>'),
    ).toThrow();

    const valid = validateAndRepairAiSvg(
      '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M4 12H20M12 4V20" stroke="#000" stroke-width="2" fill="none"/></svg>',
    );
    expect(valid.svg).toContain('<svg');
    expect(valid.pathLength).toBeGreaterThan(0);

    const parsed = parseCandidatesFromModelOutput(
      '```json\n{"candidates":[{"name":"加号","svg":"<svg viewBox=\\"0 0 24 24\\"><path d=\\"M12 5V19M5 12H19\\"/></svg>"}]}\n```',
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.name).toBe('加号');
  });
});

describe('AI config routes & lifecycle guards', () => {
  it('defaults to disabled, enforces admin-only config, never echoes API key, and requires passing test before enabling', async () => {
    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/ai/status',
      headers: { cookie: memberCookie },
    });
    expect(statusRes.statusCode).toBe(200);
    expect((statusRes.json() as AiStatusResponse).enabled).toBe(false);

    // Member cannot read or mutate admin AI config
    const memberAdminRes = await app.inject({
      method: 'GET',
      url: '/api/admin/ai-config',
      headers: { cookie: memberCookie },
    });
    expect(memberAdminRes.statusCode).toBe(403);

    // Admin updates config with API key -> key stored encrypted, never returned in response
    const updateRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/ai-config',
      headers: { cookie: adminCookie },
      payload: {
        mode: 'cloud',
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        apiKey: 'sk-super-secret-value-9999',
      },
    });
    expect(updateRes.statusCode).toBe(200);
    const rawUpdateText = updateRes.body;
    expect(rawUpdateText).not.toContain('sk-super-secret-value-9999');
    const updated = (updateRes.json() as { config: AiConfigSummary }).config;
    expect(updated.hasApiKey).toBe(true);
    expect(updated.enabled).toBe(false);
    expect(updated.lastTestStatus).toBe('untested');

    // Enabling without passing test must fail with 400
    const toggleRes = await app.inject({
      method: 'POST',
      url: '/api/admin/ai-config/toggle',
      headers: { cookie: adminCookie },
      payload: { enabled: true },
    });
    expect(toggleRes.statusCode).toBe(400);

    // Calling generate while AI service is disabled must fail with 400
    const genRes = await app.inject({
      method: 'POST',
      url: '/api/ai/generate',
      headers: { cookie: memberCookie },
      payload: { prompt: '极简设置齿轮图标', count: 2 },
    });
    expect(genRes.statusCode).toBe(400);
  });
});
