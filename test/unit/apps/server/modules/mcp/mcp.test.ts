import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { APP_VERSION } from '@rinova/shared';
import type {
  CreateApiTokenResponse,
  McpDownloadReleaseOutput,
  McpGetIconsOutput,
  McpListLibrariesOutput,
  McpSearchIconsOutput,
} from '@rinova/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

const MONO_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M3 10L12 3L21 10V20H3V10Z"/></svg>';
const COLOR_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="12" r="5" fill="#e11d48"/><circle cx="16" cy="12" r="5" fill="#2563eb"/></svg>';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let patToken: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function callMcp(
  method: string,
  params: Record<string, unknown> = {},
  token: string | null = patToken,
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/mcp',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload: { jsonrpc: '2.0', id: 1, method, params },
  });
  return { statusCode: res.statusCode, body: res.json() as Record<string, unknown> };
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-mcp-'));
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

  const tokenRes = await app.inject({
    method: 'POST',
    url: '/api/profile/tokens',
    headers: { cookie: adminCookie },
    payload: { name: 'MCP Test Token' },
  });
  patToken = (tokenRes.json() as CreateApiTokenResponse).plainToken;
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('POST /api/mcp read-only MCP service', () => {
  it('requires authentication and exposes strictly the 6 read-only tools', async () => {
    const unauth = await callMcp('initialize', {}, null);
    expect(unauth.statusCode).toBe(401);

    const init = await callMcp('initialize');
    expect(init.statusCode).toBe(200);
    const serverInfo = { name: 'rinova-iconfont', version: APP_VERSION };
    expect(init.body.result).toMatchObject({ serverInfo });

    const metadata = await app.inject({
      method: 'GET',
      url: '/api/mcp',
      headers: { authorization: `Bearer ${patToken}` },
    });
    expect(metadata.statusCode).toBe(200);
    expect(metadata.json()).toMatchObject(serverInfo);

    const toolsRes = await callMcp('tools/list');
    expect(toolsRes.statusCode).toBe(200);
    const tools = (toolsRes.body.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([
      'download_release',
      'get_icons',
      'get_release',
      'list_libraries',
      'list_releases',
      'search_icons',
    ]);
  });

  it('serves strictly published snapshots, enforces version lock, never fabricates font usage for svg-only icons, and matches web ZIP SHA-256', async () => {
    // 1. Create published project with 1 font icon + 1 svg-only multicolor icon
    const projRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: adminCookie },
      payload: { name: '产品图标库', slug: 'product-icons' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/imports/commit`,
      headers: { cookie: adminCookie },
      payload: { slug: 'home', displayName: '首页', svg: MONO_SVG },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/imports/commit`,
      headers: { cookie: adminCookie },
      payload: { slug: 'brand-badge', displayName: '彩色徽标', svg: COLOR_SVG },
    });

    const pInfo = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}`,
      headers: { cookie: adminCookie },
    });
    const draftRev = (pInfo.json() as { project: { draftRevision: number } }).project.draftRevision;
    const pubRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/releases`,
      headers: { cookie: adminCookie },
      payload: { expectedDraftRevision: draftRev, version: 'v1', notes: '首个正式版' },
    });
    expect(pubRes.statusCode).toBe(201);
    const releaseId = (pubRes.json() as { release: { id: string } }).release.id;

    // Add a draft-only icon AFTER release -> must NEVER appear in MCP
    await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/imports/commit`,
      headers: { cookie: adminCookie },
      payload: { slug: 'unreleased-secret', displayName: '未发布图标', svg: MONO_SVG },
    });

    // 2. list_libraries
    const libsRes = await callMcp('tools/call', { name: 'list_libraries', arguments: {} });
    const libsData = (libsRes.body.result as { structuredContent: McpListLibrariesOutput })
      .structuredContent;
    expect(libsData.libraries.map((l) => l.slug)).toEqual(['product-icons']);

    // 3. search_icons never leaks unreleased-secret
    const leakSearch = await callMcp('tools/call', {
      name: 'search_icons',
      arguments: { q: 'unreleased-secret' },
    });
    const leakData = (leakSearch.body.result as { structuredContent: McpSearchIconsOutput }).structuredContent;
    expect(leakData.icons).toHaveLength(0);

    // 4. get_icons returns font usage for font icon, and NO fabricated font usage for svg-only icon
    const iconsRes = await callMcp('tools/call', {
      name: 'get_icons',
      arguments: { library: 'product-icons', version: 'v1', icons: ['home', 'brand-badge'] },
    });
    const iconsData = (iconsRes.body.result as { structuredContent: McpGetIconsOutput }).structuredContent;
    const home = iconsData.results.find((r) => r.requested === 'home')!.icon!;
    const badge = iconsData.results.find((r) => r.requested === 'brand-badge')!.icon!;
    expect(home.mode).toBe('font');
    expect(home.className).toBe('icon-home');
    expect(home.unicode).toMatch(/^U\+/);
    expect(home.htmlSnippet).toContain('icon-home');

    expect(badge.mode).toBe('svg-only');
    expect(badge.className).toBeNull();
    expect(badge.unicode).toBeNull();
    expect(badge.source.license).toBeTruthy();

    // 5. download_release SHA-256 matches Web ZIP download
    const mcpZip = await callMcp('tools/call', {
      name: 'download_release',
      arguments: { library: 'product-icons', version: 'v1', includeBase64: true },
    });
    const zipData = (mcpZip.body.result as { structuredContent: McpDownloadReleaseOutput }).structuredContent;

    const webZip = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/releases/${releaseId}/download`,
      headers: { cookie: adminCookie },
    });
    expect(webZip.statusCode).toBe(200);
    const webHash = createHash('sha256').update(webZip.rawPayload).digest('hex');
    expect(zipData.sha256).toBe(webHash);
    expect(zipData.contentBase64).toBeTruthy();
    expect(Buffer.from(zipData.contentBase64!, 'base64').equals(webZip.rawPayload)).toBe(true);
  });
});
