import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@src/server/app.js';
import { loadConfig } from '@src/server/config.js';
import { openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { sessions, users } from '@src/server/db/schema.js';
import { createOrm } from '@src/server/db/client.js';

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected a Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-auth-'));
  sqlite = openSqliteDatabase(path.join(dataDir, 'rinova.db'));
  runMigrations(sqlite);
  app = buildApp({ config: loadConfig({ DATA_DIR: dataDir }), sqlite, logger: false });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('GET /api/auth/status', () => {
  it('reports uninitialized before setup and initialized afterwards', async () => {
    const before = await app.inject({ method: 'GET', url: '/api/auth/status' });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ initialized: false });

    await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
    });

    const after = await app.inject({ method: 'GET', url: '/api/auth/status' });
    expect(after.json()).toEqual({ initialized: true });
  });
});

describe('POST /api/auth/setup', () => {
  it('creates the first admin, starts a session and sets an HttpOnly cookie', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: '  Admin  ', displayName: '  系统管理员  ', password: 'secret123' },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json() as {
      user: { id: string; username: string; displayName: string; role: string; avatarPath: null };
    };
    expect(body.user.id).toMatch(/^[0-9A-Z]{26}$/);
    expect(body.user.username).toBe('admin');
    expect(body.user.displayName).toBe('系统管理员');
    expect(body.user.role).toBe('admin');
    expect(body.user.avatarPath).toBeNull();

    const setCookie = response.headers['set-cookie'];
    const cookieText = Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie);
    expect(cookieText).toContain('rinova_session=');
    expect(cookieText).toContain('HttpOnly');
    expect(cookieText).toContain('SameSite=Lax');
    expect(cookieText).toContain('Path=/');
    expect(cookieText).toMatch(/Max-Age=\d+/);

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: getSessionCookie(response) },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ user: body.user });
  });

  it('rejects invalid input with VALIDATION_ERROR details', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: '-bad', displayName: '', password: '123' },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json() as {
      error: { code: string; message: string; details: Array<{ path: string; message: string }> };
    };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details.map((issue) => issue.path).sort()).toEqual([
      'displayName',
      'password',
      'username',
    ]);
  });

  it('refuses to initialize a second time', async () => {
    const payload = { username: 'admin', displayName: '管理员', password: 'secret123' };
    await app.inject({ method: 'POST', url: '/api/auth/setup', payload });

    const second = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'other', displayName: '另一人', password: 'secret456' },
    });

    expect(second.statusCode).toBe(409);
    expect(second.json()).toEqual({
      error: { code: 'ALREADY_INITIALIZED', message: '系统已完成初始化，无法重复创建管理员' },
    });
  });

  it('creates exactly one admin under concurrent setup requests', async () => {
    const [first, second] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/auth/setup',
        payload: { username: 'first', displayName: '甲', password: 'secret123' },
      }),
      app.inject({
        method: 'POST',
        url: '/api/auth/setup',
        payload: { username: 'second', displayName: '乙', password: 'secret456' },
      }),
    ]);

    expect([first.statusCode, second.statusCode].sort()).toEqual([201, 409]);

    const orm = createOrm(sqlite);
    const admins = orm.select().from(users).all();
    expect(admins).toHaveLength(1);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
    });
  });

  it('logs in with correct credentials and returns the user', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'ADMIN', password: 'secret123' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      user: { username: 'admin', displayName: '管理员', role: 'admin' },
    });
    expect(response.headers['set-cookie']).toBeTruthy();
  });

  it('rejects a wrong password or unknown user with INVALID_CREDENTIALS', async () => {
    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'wrong-password' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual({
      error: { code: 'INVALID_CREDENTIALS', message: '账号或密码错误' },
    });

    const unknownUser = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'nobody', password: 'secret123' },
    });
    expect(unknownUser.statusCode).toBe(401);
    expect(unknownUser.json()).toEqual({
      error: { code: 'INVALID_CREDENTIALS', message: '账号或密码错误' },
    });
  });

  it('blocks a disabled account at login and invalidates its existing sessions', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'secret123' },
    });
    const loginCookie = getSessionCookie(login);

    sqlite.exec('UPDATE users SET is_active = 0');

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: loginCookie },
    });
    expect(me.statusCode).toBe(401);
    expect(me.json()).toEqual({
      error: { code: 'ACCOUNT_DISABLED', message: '账号已停用，无法访问' },
    });

    const disabledLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'secret123' },
    });
    expect(disabledLogin.statusCode).toBe(403);
    expect(disabledLogin.json()).toEqual({
      error: {
        code: 'ACCOUNT_DISABLED',
        message: '该账号已被管理员停用，无法查看项目或下载历史包',
      },
    });
  });
});

describe('GET /api/auth/me and POST /api/auth/logout', () => {
  it('requires a valid session for protected endpoints', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/auth/me' });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({
      error: { code: 'UNAUTHENTICATED', message: '未登录或会话已过期' },
    });
  });

  it('rejects a forged or expired session token', async () => {
    const forged = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: 'rinova_session=forged-token' },
    });
    expect(forged.statusCode).toBe(401);

    const setupResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
    });
    const cookie = getSessionCookie(setupResponse);
    const orm = createOrm(sqlite);
    sqlite.exec('UPDATE sessions SET expires_at = 1');

    const expired = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(expired.statusCode).toBe(401);
    expect(orm.select().from(sessions).all()).toHaveLength(0);
    const log = readFileSync(path.join(dataDir, 'diagnostics/events.jsonl'), 'utf8');
    expect(log).toContain('invalid_session');
    expect(log).toContain('expired_session');
    expect(log).toContain(expired.headers['x-request-id']);
    expect(log).not.toMatch(/forged-token|secret123|管理员|rinova_session/);
    expect(log).not.toContain(cookie.split('=')[1]);
  });

  it('logs out by deleting the session and clearing the cookie', async () => {
    const setupResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/setup',
      payload: { username: 'admin', displayName: '管理员', password: 'secret123' },
    });
    const cookie = getSessionCookie(setupResponse);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    });
    expect(logout.statusCode).toBe(204);

    const cleared = logout.headers['set-cookie'];
    const clearedText = Array.isArray(cleared) ? cleared.join(';') : String(cleared);
    expect(clearedText).toContain('rinova_session=;');

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(me.statusCode).toBe(401);
  });
});

it('诊断轮换、丢弃外部关联标识和查询串，不公开诊断文件', async () => {
  const file = path.join(dataDir, 'diagnostics/events.jsonl');
  const request = { url: '/api/auth/me?token=private', headers: { 'request-id': 'private' } };
  const response = await app.inject(request);
  expect(response.statusCode).toBe(401);
  const row = JSON.parse(readFileSync(file, 'utf8'));
  expect(row).toMatchObject({
    stage: 'auth.me', result: 'missing_credentials', requestId: response.headers['x-request-id'],
    elapsedMs: expect.any(Number), status: 401,
  });
  expect(JSON.stringify(row)).not.toContain('private');
  writeFileSync(file, 'x'.repeat(1_048_576));
  await app.inject(request);
  expect(readFileSync(file + '.1', 'utf8')).toHaveLength(1_048_576);
  expect(readFileSync(file, 'utf8').length).toBeLessThan(1024);
  expect((await app.inject('/diagnostics/events.jsonl')).body).not.toContain('missing_credentials');
});
