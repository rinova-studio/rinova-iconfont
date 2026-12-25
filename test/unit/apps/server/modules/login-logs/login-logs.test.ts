import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  ERROR_CODES,
  LOGIN_LOG_RETENTION_DAYS,
  LOGIN_LOG_RETENTION_MS,
  type LoginLogsResponse,
} from '@rinova/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuildAppOptions } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { createOrm, openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { loginLogs, sessions, users } from '@src/server/db/schema.js';
import { AppError } from '@src/server/errors.js';
import { normalizeClientIp } from '@src/server/modules/login-logs/service.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let fakeNow: number;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected a Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

async function createTestApp(
  envOverrides: NodeJS.ProcessEnv = {},
  extra: Partial<BuildAppOptions> = {},
): Promise<FastifyInstance> {
  const instance = buildApp({
    config: loadConfig({ DATA_DIR: dataDir, ...envOverrides }),
    sqlite,
    logger: false,
    loginLogsNow: () => fakeNow,
    ...extra,
  });
  await instance.ready();
  return instance;
}

async function setupAdmin(instance: FastifyInstance): Promise<string> {
  const res = await instance.inject({
    method: 'POST',
    url: '/api/auth/setup',
    payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
  });
  expect(res.statusCode).toBe(201);
  return getSessionCookie(res);
}

async function createMember(
  instance: FastifyInstance,
  adminCookie: string,
  username: string,
  displayName: string,
  password: string,
): Promise<{ id: string }> {
  const res = await instance.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { cookie: adminCookie },
    payload: { username, displayName, role: 'member', password },
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { user: { id: string } }).user;
}

beforeEach(async () => {
  fakeNow = Date.UTC(2026, 11, 24, 12, 0, 0);
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-login-logs-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  app = await createTestApp();
});

afterEach(async () => {
  if (app) {
    await app.close();
  }
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('normalizeClientIp', () => {
  it('normalizes IPv4, IPv4-mapped IPv6 and IPv6 addresses, returning null when unknown', () => {
    expect(normalizeClientIp('192.168.1.25')).toBe('192.168.1.25');
    expect(normalizeClientIp('::ffff:10.0.0.8')).toBe('10.0.0.8');
    expect(normalizeClientIp('::1')).toBe('::1');
    expect(normalizeClientIp('2001:db8::1')).toBe('2001:db8::1');
    expect(normalizeClientIp('[2001:db8::2]')).toBe('2001:db8::2');
    expect(normalizeClientIp('')).toBeNull();
    expect(normalizeClientIp('   ')).toBeNull();
    expect(normalizeClientIp('not-an-ip')).toBeNull();
    expect(normalizeClientIp(null)).toBeNull();
  });
});

describe('GET /api/admin/login-logs access control', () => {
  it('allows only admins and rejects unauthenticated visitors, members (including project creators), and Bearer PATs', async () => {
    const adminCookie = await setupAdmin(app);
    await createMember(app, adminCookie, 'alice', '爱丽丝', 'alice123');

    const aliceLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'alice123' },
    });
    expect(aliceLogin.statusCode).toBe(200);
    const aliceCookie = getSessionCookie(aliceLogin);

    // Let alice create a project (project creator is still non-admin)
    const createProj = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { cookie: aliceCookie },
      payload: { name: '测试项目' },
    });
    expect(createProj.statusCode).toBe(201);

    // Create a read-only PAT as admin
    const tokenRes = await app.inject({
      method: 'POST',
      url: '/api/profile/tokens',
      headers: { cookie: adminCookie },
      payload: { name: 'CI Token', expiresInDays: 30 },
    });
    expect(tokenRes.statusCode).toBe(201);
    const pat = (tokenRes.json() as { plainToken: string }).plainToken;

    // Using PAT on allowed read-only MCP endpoint must NOT create a login log
    const mcpReq = await app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: { authorization: `Bearer ${pat}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(mcpReq.statusCode).toBe(200);

    // 1. Unauthenticated visitor -> 401
    const unauth = await app.inject({ method: 'GET', url: '/api/admin/login-logs' });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json()).toMatchObject({ error: { code: ERROR_CODES.UNAUTHENTICATED } });

    // 2. Logged-in member (project creator) -> 403
    const memberReq = await app.inject({
      method: 'GET',
      url: '/api/admin/login-logs',
      headers: { cookie: aliceCookie },
    });
    expect(memberReq.statusCode).toBe(403);
    expect(memberReq.json()).toMatchObject({ error: { code: ERROR_CODES.FORBIDDEN } });

    // 3. Admin read-only Bearer PAT -> 403
    const patReq = await app.inject({
      method: 'GET',
      url: '/api/admin/login-logs',
      headers: { authorization: `Bearer ${pat}` },
    });
    expect(patReq.statusCode).toBe(403);
    expect(patReq.json()).toMatchObject({ error: { code: ERROR_CODES.FORBIDDEN } });

    // 4. Admin browser session -> 200
    const adminReq = await app.inject({
      method: 'GET',
      url: '/api/admin/login-logs',
      headers: { cookie: adminCookie },
    });
    expect(adminReq.statusCode).toBe(200);
    const body = adminReq.json() as LoginLogsResponse;
    expect(body.retentionDays).toBe(LOGIN_LOG_RETENTION_DAYS);
    expect(body.total).toBe(1);
    expect(body.logs[0]?.username).toBe('alice');
  });
});

describe('login attempt recording scope, reasons, snapshots and privacy', () => {
  it('records only password login attempts (not setup/me/logout/password-change/invalid-format) in newest-first order', async () => {
    const adminCookie = await setupAdmin(app);
    await createMember(app, adminCookie, 'linxi', '林溪', 'pass1234');

    const ua =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

    // Invalid format login should NOT be recorded
    const invalidLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'user-agent': ua },
      payload: { username: '-bad', password: '' },
    });
    expect(invalidLogin.statusCode).toBe(400);

    // 1. Failed login (wrong password)
    fakeNow += 1000;
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '203.0.113.10',
      headers: { 'user-agent': ua },
      payload: { username: 'LinXi', password: 'wrong-password-secret' },
    });
    expect(wrong.statusCode).toBe(401);

    // 2. Successful login
    fakeNow += 1000;
    const ok = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '::ffff:203.0.113.10',
      headers: { 'user-agent': ua },
      payload: { username: 'linxi', password: 'pass1234' },
    });
    expect(ok.statusCode).toBe(200);
    const linxiCookie = getSessionCookie(ok);

    // Subsequent session check, profile password change, and logout must NOT add logs
    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: linxiCookie },
    });
    expect(me.statusCode).toBe(200);

    const changePw = await app.inject({
      method: 'POST',
      url: '/api/profile/password',
      headers: { cookie: linxiCookie, 'user-agent': ua },
      payload: { currentPassword: 'pass1234', newPassword: 'newpassword123' },
    });
    expect(changePw.statusCode).toBe(200);
    const rotatedCookie = getSessionCookie(changePw);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: rotatedCookie },
    });
    expect(logout.statusCode).toBe(204);

    // Query logs as admin
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/login-logs',
      headers: { cookie: adminCookie },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as LoginLogsResponse;
    expect(body.total).toBe(2);
    expect(body.logs).toHaveLength(2);

    // Newest first: success then failed
    expect(body.logs[0]).toMatchObject({
      username: 'linxi',
      displayName: '林溪',
      ipAddress: '203.0.113.10',
      deviceName: 'Mac 电脑',
      osName: 'macOS',
      browserName: 'Chrome 131',
      status: 'success',
      failureReason: null,
    });
    expect(body.logs[1]).toMatchObject({
      username: 'linxi',
      displayName: '林溪',
      ipAddress: '203.0.113.10',
      deviceName: 'Mac 电脑',
      osName: 'macOS',
      browserName: 'Chrome 131',
      status: 'failed',
      failureReason: 'invalid_credentials',
    });

    // Privacy check: no passwords, cookies, hashes or raw UA in response or DB table
    const serializedResponse = JSON.stringify(body);
    expect(serializedResponse).not.toMatch(/wrong-password-secret|pass1234|newpassword123|rinova_session|AppleWebKit/);
    const orm = createOrm(sqlite);
    const dbRows = orm.select().from(loginLogs).all();
    expect(JSON.stringify(dbRows)).not.toMatch(/wrong-password-secret|pass1234|AppleWebKit/);
  });

  it('records unknown username with null displayName, distinguishes disabled-account wrong vs right password, and keeps historical snapshots immutable', async () => {
    const adminCookie = await setupAdmin(app);
    const bob = await createMember(app, adminCookie, 'bob', '鲍勃', 'bobpass123');

    // Disable bob
    const disableRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${bob.id}/status`,
      headers: { cookie: adminCookie },
      payload: { isActive: false },
    });
    expect(disableRes.statusCode).toBe(200);

    // 1. Unknown valid username -> invalid_credentials & displayName null
    fakeNow += 1000;
    const unknownRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: '  Ghost.User  ', password: 'any-password' },
    });
    expect(unknownRes.statusCode).toBe(401);

    // 2. Disabled user with WRONG password -> still invalid_credentials
    fakeNow += 1000;
    const disabledWrong = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bob', password: 'wrong-password' },
    });
    expect(disabledWrong.statusCode).toBe(401);

    // 3. Disabled user with RIGHT password -> account_disabled
    fakeNow += 1000;
    const disabledRight = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'bob', password: 'bobpass123' },
    });
    expect(disabledRight.statusCode).toBe(403);

    // Later create user 'ghost.user' and rename 'bob' -> old logs must NOT backfill
    await createMember(app, adminCookie, 'ghost.user', '后来创建的幽灵', 'ghost123');
    sqlite.exec(`UPDATE users SET display_name = '改名后的鲍勃' WHERE username = 'bob'`);

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/login-logs',
      headers: { cookie: adminCookie },
    });
    const body = res.json() as LoginLogsResponse;
    expect(body.logs.map((row) => ({
      username: row.username,
      displayName: row.displayName,
      status: row.status,
      failureReason: row.failureReason,
    }))).toEqual([
      { username: 'bob', displayName: '鲍勃', status: 'failed', failureReason: 'account_disabled' },
      { username: 'bob', displayName: '鲍勃', status: 'failed', failureReason: 'invalid_credentials' },
      { username: 'ghost.user', displayName: null, status: 'failed', failureReason: 'invalid_credentials' },
    ]);
  });

  it('records rate_limited only when explicitly rejected by platform rate limiting (never inferred from retries)', async () => {
    await app.close();
    let shouldRateLimit = false;
    app = await createTestApp(
      {},
      {
        beforeLogin: () => {
          if (shouldRateLimit) {
            throw new AppError(429, ERROR_CODES.RATE_LIMITED, '登录过于频繁，请稍后再试');
          }
        },
      },
    );
    const adminCookie = await setupAdmin(app);

    // Multiple normal wrong passwords must remain invalid_credentials
    for (let i = 0; i < 3; i += 1) {
      fakeNow += 1000;
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'admin', password: 'wrong' },
      });
      expect(failRes.statusCode).toBe(401);
    }

    // Explicit platform rate-limit rejection -> rate_limited
    shouldRateLimit = true;
    fakeNow += 1000;
    const limited = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'secret123' },
    });
    expect(limited.statusCode).toBe(429);

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/login-logs',
      headers: { cookie: adminCookie },
    });
    const body = res.json() as LoginLogsResponse;
    expect(body.total).toBe(4);
    expect(body.logs[0]?.failureReason).toBe('rate_limited');
    expect(body.logs.slice(1).every((item) => item.failureReason === 'invalid_credentials')).toBe(true);
  });

  it('respects TRUST_PROXY for source IP and stores null independently for missing client fields', async () => {
    const adminCookie = await setupAdmin(app);

    // Default TRUST_PROXY=false -> ignore X-Forwarded-For, missing UA -> null fields
    fakeNow += 1000;
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '10.1.2.3',
      headers: {
        'x-forwarded-for': '198.51.100.42',
        'user-agent': '',
      },
      payload: { username: 'admin', password: 'secret123' },
    });

    // Partial UA: Mac OS known, browser unknown
    fakeNow += 1000;
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '10.1.2.4',
      headers: {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) CustomAgent/2.0',
      },
      payload: { username: 'admin', password: 'secret123' },
    });

    // Restart app with TRUST_PROXY=true -> honors X-Forwarded-For
    await app.close();
    app = await createTestApp({ TRUST_PROXY: 'true' });

    fakeNow += 1000;
    const proxyLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: '127.0.0.1',
      headers: {
        'x-forwarded-for': '198.51.100.77, 10.0.0.1',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/133.0',
      },
      payload: { username: 'admin', password: 'secret123' },
    });
    expect(proxyLogin.statusCode).toBe(200);
    const proxyAdminCookie = getSessionCookie(proxyLogin);

    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/login-logs',
      headers: { cookie: proxyAdminCookie },
    });
    const body = res.json() as LoginLogsResponse;
    expect(body.logs[0]).toMatchObject({
      ipAddress: '198.51.100.77',
      deviceName: 'Windows 电脑',
      osName: 'Windows 10/11',
      browserName: 'Firefox 133',
    });
    expect(body.logs[1]).toMatchObject({
      ipAddress: '10.1.2.4',
      deviceName: 'Mac 电脑',
      osName: 'macOS',
      browserName: null,
    });
    expect(body.logs[2]).toMatchObject({
      ipAddress: '10.1.2.3',
      deviceName: null,
      osName: null,
      browserName: null,
    });
    void adminCookie;
  });
});

describe('filtering, stable ordering, pagination and 90-day retention', () => {
  it('supports combined exact username, date range boundaries, status filter and stable same-ms ordering', async () => {
    const adminCookie = await setupAdmin(app);
    await createMember(app, adminCookie, 'alice', '爱丽丝', 'alice123');
    await createMember(app, adminCookie, 'alice2', '二号爱丽丝', 'alice123');

    const day1Start = Date.UTC(2026, 11, 20, 0, 0, 0);
    const day2Start = Date.UTC(2026, 11, 21, 0, 0, 0);

    // alice at exact day1Start (00:00:00.000) -> failed
    fakeNow = day1Start;
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'wrong' },
    });
    // alice at exact SAME millisecond -> success (must sort ahead of failed)
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'alice123' },
    });
    // alice2 on day1 -> failed (must be excluded by exact match on alice)
    fakeNow = day1Start + 3_600_000;
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice2', password: 'wrong' },
    });
    // alice at exact day2Start (next-day midnight) -> failed (must be excluded when to=day2Start)
    fakeNow = day2Start;
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'alice', password: 'wrong' },
    });

    // Advance clock to query time (within 90 days)
    fakeNow = Date.UTC(2026, 11, 24, 12, 0, 0);

    // Filter with '  Alice  ' + day1 range [day1Start, day2Start) -> matches both day1 alice rows, excludes alice2 and day2Start
    const day1Alice = await app.inject({
      method: 'GET',
      url: `/api/admin/login-logs?username=${encodeURIComponent('  Alice  ')}&from=${day1Start}&to=${day2Start}`,
      headers: { cookie: adminCookie },
    });
    expect(day1Alice.statusCode).toBe(200);
    const day1Body = day1Alice.json() as LoginLogsResponse;
    expect(day1Body.total).toBe(2);
    expect(day1Body.logs.map((r) => [r.username, r.status, r.createdAt])).toEqual([
      ['alice', 'success', day1Start],
      ['alice', 'failed', day1Start],
    ]);

    // Display name must NOT match username filter
    const byDisplayName = await app.inject({
      method: 'GET',
      url: `/api/admin/login-logs?username=${encodeURIComponent('爱丽丝')}`,
      headers: { cookie: adminCookie },
    });
    expect((byDisplayName.json() as LoginLogsResponse).total).toBe(0);
    expect((byDisplayName.json() as LoginLogsResponse).hasAny).toBe(true);

    // Combined 3-way filter: username + status=failed + date range
    const combined = await app.inject({
      method: 'GET',
      url: `/api/admin/login-logs?username=alice&status=failed&from=${day1Start}&to=${day2Start}`,
      headers: { cookie: adminCookie },
    });
    const combinedBody = combined.json() as LoginLogsResponse;
    expect(combinedBody.total).toBe(1);
    expect(combinedBody.logs[0]?.status).toBe('failed');
    expect(combinedBody.logs[0]?.createdAt).toBe(day1Start);

    // Inverted bounds rejected with 400
    const inverted = await app.inject({
      method: 'GET',
      url: `/api/admin/login-logs?from=${day2Start}&to=${day1Start}`,
      headers: { cookie: adminCookie },
    });
    expect(inverted.statusCode).toBe(400);
    expect(inverted.json()).toMatchObject({ error: { code: ERROR_CODES.VALIDATION_ERROR } });
  });

  it('enforces rolling 90-day retention, purges expired records on startup and query, and never affects users or sessions', async () => {
    const adminCookie = await setupAdmin(app);
    const baseNow = Date.UTC(2026, 11, 24, 12, 0, 0);

    // Record 1: 90 days + 1s ago (expired success)
    fakeNow = baseNow - LOGIN_LOG_RETENTION_MS - 1000;
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'secret123' },
    });

    // Record 2: exact 90 days ago (expired failed)
    fakeNow = baseNow - LOGIN_LOG_RETENTION_MS;
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'wrong' },
    });

    // Record 3: 90 days - 1s ago (still retained!)
    fakeNow = baseNow - LOGIN_LOG_RETENTION_MS + 1000;
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'wrong' },
    });

    // Record 4: current login (active session)
    fakeNow = baseNow;
    const activeLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'secret123' },
    });
    expect(activeLogin.statusCode).toBe(200);
    const activeCookie = getSessionCookie(activeLogin);

    // Simulate server restart after downtime -> startup cleanup must purge expired rows
    await app.close();
    app = await createTestApp();

    const orm = createOrm(sqlite);
    const remainingInDb = orm.select().from(loginLogs).all();
    expect(remainingInDb).toHaveLength(2);
    expect(remainingInDb.every((row) => row.createdAt > baseNow - LOGIN_LOG_RETENTION_MS)).toBe(true);

    // Users and active sessions must remain untouched
    expect(orm.select().from(users).all()).toHaveLength(1);
    expect(orm.select().from(sessions).all().length).toBeGreaterThanOrEqual(1);
    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: activeCookie },
    });
    expect(me.statusCode).toBe(200);

    // Expired records cannot be retrieved even with an explicit wide date filter
    const queried = await app.inject({
      method: 'GET',
      url: `/api/admin/login-logs?from=0&to=${baseNow + 10_000}`,
      headers: { cookie: activeCookie },
    });
    expect(queried.statusCode).toBe(200);
    const body = queried.json() as LoginLogsResponse;
    expect(body.total).toBe(2);
    expect(body.logs.map((r) => r.createdAt)).toEqual([
      baseNow,
      baseNow - LOGIN_LOG_RETENTION_MS + 1000,
    ]);

    // Advance by 1 second so Record 3 reaches exact 90 days -> excluded & deleted on query
    fakeNow = baseNow + 1000;
    const afterOneSecond = await app.inject({
      method: 'GET',
      url: '/api/admin/login-logs',
      headers: { cookie: activeCookie },
    });
    const afterBody = afterOneSecond.json() as LoginLogsResponse;
    expect(afterBody.total).toBe(1);
    expect(afterBody.logs[0]?.createdAt).toBe(baseNow);
    expect(orm.select().from(loginLogs).all()).toHaveLength(1);
    void adminCookie;
  });
});
