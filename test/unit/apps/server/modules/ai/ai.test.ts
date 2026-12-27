import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AiConfigSummary, AiListModelsResponse, AiStatusResponse } from '@rinova/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { decryptSecret, encryptSecret, redactSecretFromText } from '@src/server/modules/ai/crypto.js';
import {
  listAiProviderModels,
  resolveChatEndpoint,
  resolveModelsEndpoint,
  type AiFetchFn,
} from '@src/server/modules/ai/provider.js';
import {
  hasDangerousMarkup,
  parseCandidatesFromModelOutput,
  validateAndRepairAiSvg,
} from '@src/server/modules/ai/validator.js';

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

  it('rejects dangerous SVG payloads, while accepting clean 24x24 icons', () => {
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
  it('平台 Debug 缺省关闭，仅管理员可切换，成员可读取结果', async () => {
    const read = async () => (await app.inject({ method: 'GET', url: '/api/ai/status',
      headers: { cookie: memberCookie } })).json().debugEnabled;
    const write = (cookie: string, enabled: unknown) => app.inject({ method: 'POST',
      url: '/api/admin/ai-config/debug', headers: { cookie }, payload: { enabled } });
    expect(await read()).toBe(false);
    expect((await write(memberCookie, true)).statusCode).toBe(403);
    expect((await write(adminCookie, 'true')).statusCode).toBe(400);
    for (const enabled of [true, false]) {
      expect((await write(adminCookie, enabled)).statusCode).toBe(200);
      expect(await read()).toBe(enabled);
    }
  });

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
    const unauthenticated = await app.inject({
      method: 'POST', url: '/api/ai/chat', headers: { accept: 'text/event-stream' },
      payload: { prompt: '诊断', debug: true, debugOutput: true },
    });
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.body).not.toContain('data-rinova');
  });
});

describe('AI endpoint resolution & model listing', () => {
  it('resolves chat and models endpoints across mainstream providers', () => {
    expect(resolveChatEndpoint('openai', 'https://api.openai.com/v1')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    expect(resolveModelsEndpoint('openai', 'https://api.openai.com/v1')).toBe(
      'https://api.openai.com/v1/models',
    );
    expect(resolveChatEndpoint('openai-compatible', 'https://open.bigmodel.cn/api/paas/v4')).toBe(
      'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    );
    expect(resolveModelsEndpoint('openai-compatible', 'https://open.bigmodel.cn/api/paas/v4')).toBe(
      'https://open.bigmodel.cn/api/paas/v4/models',
    );
    expect(
      resolveModelsEndpoint(
        'openai-compatible',
        'https://generativelanguage.googleapis.com/v1beta/openai',
      ),
    ).toBe('https://generativelanguage.googleapis.com/v1beta/openai/models');
    expect(
      resolveChatEndpoint('openai-compatible', 'https://ark.cn-beijing.volces.com/api/v3'),
    ).toBe('https://ark.cn-beijing.volces.com/api/v3/chat/completions');
    expect(resolveModelsEndpoint('anthropic', 'https://api.anthropic.com')).toBe(
      'https://api.anthropic.com/v1/models',
    );
    expect(resolveModelsEndpoint('ollama', 'http://127.0.0.1:11434')).toBe(
      'http://127.0.0.1:11434/api/tags',
    );
  });

  it('lists and deduplicates models for OpenAI, Anthropic, and Ollama providers', async () => {
    const openaiFetch: AiFetchFn = async (url, init) => {
      expect(url).toBe('https://api.deepseek.com/v1/models');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-ds-123');
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            data: [
              { id: 'deepseek-reasoner', owned_by: 'deepseek' },
              { id: 'deepseek-chat', owned_by: 'deepseek' },
              { id: 'deepseek-chat', owned_by: 'deepseek' },
            ],
          }),
      };
    };
    const dsModels = await listAiProviderModels(
      {
        provider: 'openai-compatible',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-ds-123',
      },
      openaiFetch,
    );
    expect(dsModels.map((m) => m.id)).toEqual(['deepseek-chat', 'deepseek-reasoner']);

    const anthropicFetch: AiFetchFn = async (url, init) => {
      expect(url).toBe('https://api.anthropic.com/v1/models');
      expect((init.headers as Record<string, string>)['x-api-key']).toBe('sk-ant-123');
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            data: [{ id: 'claude-sonnet-4-6', display_name: 'Claude Sonnet 4.6' }],
          }),
      };
    };
    const antModels = await listAiProviderModels(
      { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'sk-ant-123' },
      anthropicFetch,
    );
    expect(antModels).toEqual([{ id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', ownedBy: undefined }]);

    const ollamaFetch: AiFetchFn = async (url) => {
      expect(url).toBe('http://127.0.0.1:11434/api/tags');
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ models: [{ name: 'qwen2.5:14b' }] }),
      };
    };
    const ollamaModels = await listAiProviderModels(
      { provider: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
      ollamaFetch,
    );
    expect(ollamaModels.map((m) => m.id)).toEqual(['qwen2.5:14b']);
  });

  it('guards POST /api/admin/ai-config/models and reuses saved encrypted API key', async () => {
    const memberRes = await app.inject({
      method: 'POST',
      url: '/api/admin/ai-config/models',
      headers: { cookie: memberCookie },
      payload: {
        mode: 'cloud',
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test',
      },
    });
    expect(memberRes.statusCode).toBe(403);

    const missingKeyRes = await app.inject({
      method: 'POST',
      url: '/api/admin/ai-config/models',
      headers: { cookie: adminCookie },
      payload: {
        mode: 'cloud',
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      },
    });
    expect(missingKeyRes.statusCode).toBe(400);

    // Mount an app with mocked aiFetchFn to verify saved encrypted key reuse
    const mockFetch: AiFetchFn = async (_url, init) => {
      expect((init.headers as Record<string, string>).Authorization).toBe(
        'Bearer sk-saved-secret-key',
      );
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({ data: [{ id: 'gpt-4.1-mini' }, { id: 'gpt-4o-mini' }] }),
      };
    };
    const appWithMock = buildApp({
      config: loadConfig({ DATA_DIR: dataDir }),
      sqlite,
      logger: false,
      aiFetchFn: mockFetch,
    });
    await appWithMock.ready();
    try {
      const saveRes = await appWithMock.inject({
        method: 'PUT',
        url: '/api/admin/ai-config',
        headers: { cookie: adminCookie },
        payload: {
          mode: 'cloud',
          provider: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
          apiKey: 'sk-saved-secret-key',
        },
      });
      expect(saveRes.statusCode).toBe(200);

      const listRes = await appWithMock.inject({
        method: 'POST',
        url: '/api/admin/ai-config/models',
        headers: { cookie: adminCookie },
        payload: {
          mode: 'cloud',
          provider: 'openai',
          baseUrl: 'https://api.openai.com/v1',
        },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.body).not.toContain('sk-saved-secret-key');
      const body = listRes.json() as AiListModelsResponse;
      expect(body.models.map((m) => m.id)).toEqual(['gpt-4.1-mini', 'gpt-4o-mini']);
    } finally {
      await appWithMock.close();
    }
  });
});
