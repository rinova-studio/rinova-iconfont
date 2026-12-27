import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { APP_NAME, APP_VERSION, PLATFORM_RELEASES, type PlatformReleaseNote } from '@rinova/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let memberCookie: string;
let memberPassword: string;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-about-'));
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
    payload: { username: 'linxi', displayName: '林溪', role: 'member' },
  });
  memberPassword = (created.json() as { temporaryPassword: string }).temporaryPassword;

  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'linxi', password: memberPassword },
  });
  memberCookie = getSessionCookie(loginRes);
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('about and per-user release update read tracking', () => {
  it('returns current version, fixed release date, and categorized changelogs for both admin and member', async () => {
    for (const cookie of [adminCookie, memberCookie]) {
      const status = await app.inject({
        method: 'GET',
        url: '/api/about/status',
        headers: { cookie },
      });
      expect(status.statusCode).toBe(200);
      expect(status.json()).toEqual({
        appName: APP_NAME,
        currentVersion: APP_VERSION,
        releasedAt: '2026-12-27',
        hasUnreadUpdate: true,
        lastReadVersion: null,
      });

      const about = await app.inject({
        method: 'GET',
        url: '/api/about',
        headers: { cookie },
      });
      expect(about.statusCode).toBe(200);
      const body = about.json() as {
        currentVersion: string;
        releasedAt: string;
        hasUnreadUpdate: boolean;
        releases: PlatformReleaseNote[];
      };
      expect(body.currentVersion).toBe(APP_VERSION);
      expect(body.releasedAt).toBe('2026-12-27');
      expect(body.hasUnreadUpdate).toBe(true);
      expect(body.releases.map((r) => r.version)).toEqual(PLATFORM_RELEASES.map((r) => r.version));
      expect(body.releases[0]?.version).toBe(APP_VERSION);
      expect(body.releases[0]).toEqual(PLATFORM_RELEASES[0]);
      expect(body.releases.map((r) => r.version)).toEqual(expect.arrayContaining(['1.5.0', '1.1.0']));
      const previous = body.releases.find((r) => r.version === '1.5.0');
      expect(previous?.summary).toContain('AI 创作');
      expect(previous?.added.length).toBeGreaterThan(0);
      expect(previous?.improved.length).toBeGreaterThan(0);
      expect(previous?.fixed.length).toBeGreaterThan(0);
    }
  });

  it('rejects unauthenticated requests with 401 and read-only PATs with 403', async () => {
    const unauth = await app.inject({ method: 'GET', url: '/api/about/status' });
    expect(unauth.statusCode).toBe(401);

    const pat = await app.inject({
      method: 'POST',
      url: '/api/profile/tokens',
      headers: { cookie: adminCookie },
      payload: { name: 'Readonly PAT' },
    });
    const plainToken = (pat.json() as { plainToken: string }).plainToken;

    for (const req of [
      { method: 'GET' as const, url: '/api/about/status' },
      { method: 'GET' as const, url: '/api/about' },
      { method: 'POST' as const, url: '/api/about/read', payload: { version: APP_VERSION } },
    ]) {
      const res = await app.inject({
        ...req,
        headers: { authorization: `Bearer ${plainToken}` },
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it('keeps unread badge when marking an older version read, clears it on current version, isolates users, and persists across re-login', async () => {
    // Viewing/marking an older version (1.0.0) must NOT clear unread badge for current version
    const oldRead = await app.inject({
      method: 'POST',
      url: '/api/about/read',
      headers: { cookie: adminCookie },
      payload: { version: '1.0.0' },
    });
    expect(oldRead.statusCode).toBe(200);
    expect(oldRead.json()).toEqual({
      readVersion: '1.0.0',
      hasUnreadUpdate: true,
      lastReadVersion: '1.0.0',
    });

    // Reject unknown versions cleanly
    const unknown = await app.inject({
      method: 'POST',
      url: '/api/about/read',
      headers: { cookie: adminCookie },
      payload: { version: '9.9.9' },
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    // Admin marks current version read -> unread clears for admin, remains true for member
    const adminRead = await app.inject({
      method: 'POST',
      url: '/api/about/read',
      headers: { cookie: adminCookie },
      payload: { version: `v${APP_VERSION}` },
    });
    expect(adminRead.statusCode).toBe(200);
    expect(adminRead.json()).toEqual({
      readVersion: APP_VERSION,
      hasUnreadUpdate: false,
      lastReadVersion: APP_VERSION,
    });

    // Idempotent repeat read
    const repeatRead = await app.inject({
      method: 'POST',
      url: '/api/about/read',
      headers: { cookie: adminCookie },
      payload: { version: APP_VERSION },
    });
    expect(repeatRead.statusCode).toBe(200);
    expect(repeatRead.json()).toMatchObject({ hasUnreadUpdate: false });

    // Member is unaffected by admin reading
    const memberStatus = await app.inject({
      method: 'GET',
      url: '/api/about/status',
      headers: { cookie: memberCookie },
    });
    expect(memberStatus.json()).toMatchObject({ hasUnreadUpdate: true, lastReadVersion: null });

    // Admin logs out and logs back in on the same version -> still read (no badge)
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: adminCookie } });
    const adminRelogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'secret123' },
    });
    const nextAdminCookie = getSessionCookie(adminRelogin);
    const adminStatusAfterRelogin = await app.inject({
      method: 'GET',
      url: '/api/about/status',
      headers: { cookie: nextAdminCookie },
    });
    expect(adminStatusAfterRelogin.json()).toMatchObject({
      hasUnreadUpdate: false,
      lastReadVersion: APP_VERSION,
    });
  });

  it('shows unread update badge again for every user after upgrading to a newer platform version', async () => {
    // Both admin and member read the current version
    await app.inject({
      method: 'POST',
      url: '/api/about/read',
      headers: { cookie: adminCookie },
      payload: { version: APP_VERSION },
    });
    await app.inject({
      method: 'POST',
      url: '/api/about/read',
      headers: { cookie: memberCookie },
      payload: { version: APP_VERSION },
    });

    // Simulate platform upgrade to 1.2.0 using the same persisted SQLite database
    await app.close();
    const upgradedReleases: PlatformReleaseNote[] = [
      {
        version: '1.2.0',
        releasedAt: '2026-12-25',
        summary: '新增单图改名与更新日志查看。',
        added: ['支持点击图标显示名称直接展开改名。'],
        improved: [],
        fixed: [],
      },
      ...PLATFORM_RELEASES,
    ];
    app = buildApp({
      config: loadConfig({ DATA_DIR: dataDir }),
      sqlite,
      logger: false,
      aboutCurrentVersion: '1.2.0',
      aboutReleases: upgradedReleases,
    });
    await app.ready();

    // Both users get unread notification again on 1.2.0
    const adminAfterUpgrade = await app.inject({
      method: 'GET',
      url: '/api/about/status',
      headers: { cookie: adminCookie },
    });
    expect(adminAfterUpgrade.json()).toMatchObject({
      currentVersion: '1.2.0',
      releasedAt: '2026-12-25',
      hasUnreadUpdate: true,
      lastReadVersion: APP_VERSION,
    });

    const memberAfterUpgrade = await app.inject({
      method: 'GET',
      url: '/api/about/status',
      headers: { cookie: memberCookie },
    });
    expect(memberAfterUpgrade.json()).toMatchObject({
      currentVersion: '1.2.0',
      releasedAt: '2026-12-25',
      hasUnreadUpdate: true,
      lastReadVersion: APP_VERSION,
    });

    // Admin reads 1.2.0 -> clears only for admin; member still has unread for 1.2.0
    await app.inject({
      method: 'POST',
      url: '/api/about/read',
      headers: { cookie: adminCookie },
      payload: { version: '1.2.0' },
    });
    expect(
      (await app.inject({ method: 'GET', url: '/api/about/status', headers: { cookie: adminCookie } })).json(),
    ).toMatchObject({ hasUnreadUpdate: false });
    expect(
      (await app.inject({ method: 'GET', url: '/api/about/status', headers: { cookie: memberCookie } })).json(),
    ).toMatchObject({ hasUnreadUpdate: true });
  });
});
