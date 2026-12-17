import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { loadConfig } from '../../config.js';
import { openSqliteDatabase, type SqliteDatabase } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { AVATAR_MAX_BYTES } from './avatar.js';

interface UserResponse {
  user: {
    id: string;
    username: string;
    displayName: string;
    role: 'admin' | 'member';
    avatarPath: string | null;
    isActive?: boolean;
    createdAt?: number;
    updatedAt?: number;
  };
}

let dataDir: string;
let sqlite: SqliteDatabase;
let app: FastifyInstance;
let adminCookie: string;
let adminId: string;

const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-png-body'),
]);
const JPEG_BYTES = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from('fake-jpeg-body'),
]);

function getSessionCookie(response: LightMyRequestResponse): string {
  const header = response.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error('Expected a Set-Cookie header');
  }
  return raw.split(';')[0]!;
}

function multipartForm(fieldName: string, filename: string, contentType: string, data: Buffer) {
  const boundary = '----RinovaTestBoundary123456';
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
    ),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    payload,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

async function createMember(username = 'linxi', displayName = '林溪', role?: 'member' | 'admin') {
  const response = await app.inject({
    method: 'POST',
    url: '/api/admin/users',
    headers: { cookie: adminCookie },
    payload: role ? { username, displayName, role } : { username, displayName },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as UserResponse & { temporaryPassword: string };
}

async function login(username: string, password: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password },
  });
}

beforeEach(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-users-'));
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
  adminId = (setup.json() as UserResponse).user.id;
});

afterEach(async () => {
  await app.close();
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('profile endpoints', () => {
  it('updates the display name and returns the updated user', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/profile',
      headers: { cookie: adminCookie },
      payload: { displayName: '  新昵称  ' },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as UserResponse;
    expect(body.user.displayName).toBe('新昵称');
    expect(body.user.username).toBe('admin');

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: adminCookie },
    });
    expect((me.json() as UserResponse).user.displayName).toBe('新昵称');
  });

  it('rejects an empty display name', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/profile',
      headers: { cookie: adminCookie },
      payload: { displayName: '   ' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('requires authentication', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/profile',
      payload: { displayName: '匿名' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('uploads a PNG avatar, stores it under storage/avatars and serves it', async () => {
    const form = multipartForm('avatar', 'me.png', 'image/png', PNG_BYTES);
    const response = await app.inject({
      method: 'POST',
      url: '/api/profile/avatar',
      headers: { cookie: adminCookie, ...form.headers },
      payload: form.payload,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as UserResponse;
    const avatarPath = body.user.avatarPath;
    expect(avatarPath).toMatch(new RegExp(`^avatars/${adminId}-[0-9a-f]{16}\\.png$`));

    const filename = path.basename(avatarPath!);
    expect(existsSync(path.join(dataDir, 'storage', 'avatars', filename))).toBe(true);

    const fetched = await app.inject({
      method: 'GET',
      url: `/api/avatars/${filename}`,
      headers: { cookie: adminCookie },
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.headers['content-type']).toContain('image/png');
    expect(fetched.rawPayload.equals(PNG_BYTES)).toBe(true);
  });

  it('replaces the previous avatar file with a new format', async () => {
    const first = multipartForm('avatar', 'me.png', 'image/png', PNG_BYTES);
    const firstResponse = await app.inject({
      method: 'POST',
      url: '/api/profile/avatar',
      headers: { cookie: adminCookie, ...first.headers },
      payload: first.payload,
    });
    const firstPath = (firstResponse.json() as UserResponse).user.avatarPath!;

    const second = multipartForm('avatar', 'me.jpg', 'image/jpeg', JPEG_BYTES);
    const secondResponse = await app.inject({
      method: 'POST',
      url: '/api/profile/avatar',
      headers: { cookie: adminCookie, ...second.headers },
      payload: second.payload,
    });

    expect(secondResponse.statusCode).toBe(200);
    const secondPath = (secondResponse.json() as UserResponse).user.avatarPath!;
    expect(secondPath).toMatch(/\.jpg$/);
    expect(secondPath).not.toBe(firstPath);

    const files = readdirSync(path.join(dataDir, 'storage', 'avatars'));
    expect(files).toEqual([path.basename(secondPath)]);
  });

  it('rejects unsupported formats, oversize files and wrong fields', async () => {
    const svg = multipartForm('avatar', 'x.svg', 'image/svg+xml', Buffer.from('<svg></svg>'));
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/profile/avatar',
      headers: { cookie: adminCookie, ...svg.headers },
      payload: svg.payload,
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({
      error: { code: 'INVALID_AVATAR', message: '头像仅支持 PNG、JPEG、WebP 格式' },
    });

    const bigBuffer = Buffer.concat([PNG_BYTES, Buffer.alloc(AVATAR_MAX_BYTES)]);
    const big = multipartForm('avatar', 'big.png', 'image/png', bigBuffer);
    const tooLarge = await app.inject({
      method: 'POST',
      url: '/api/profile/avatar',
      headers: { cookie: adminCookie, ...big.headers },
      payload: big.payload,
    });
    expect(tooLarge.statusCode).toBe(413);
    expect(tooLarge.json()).toEqual({
      error: { code: 'AVATAR_TOO_LARGE', message: '头像文件不能超过 2 MB' },
    });

    const wrongField = multipartForm('file', 'me.png', 'image/png', PNG_BYTES);
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/profile/avatar',
      headers: { cookie: adminCookie, ...wrongField.headers },
      payload: wrongField.payload,
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const notMultipart = await app.inject({
      method: 'POST',
      url: '/api/profile/avatar',
      headers: { cookie: adminCookie, 'content-type': 'application/json' },
      payload: { avatar: 'x' },
    });
    expect(notMultipart.statusCode).toBe(400);
    expect(notMultipart.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('returns 404 for missing or unsafe avatar filenames', async () => {
    const missing = await app.inject({
      method: 'GET',
      url: '/api/avatars/not-found.png',
      headers: { cookie: adminCookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });

    const unsafe = await app.inject({
      method: 'GET',
      url: '/api/avatars/secret.txt',
      headers: { cookie: adminCookie },
    });
    expect(unsafe.statusCode).toBe(404);

    const anonymous = await app.inject({
      method: 'GET',
      url: '/api/avatars/not-found.png',
    });
    expect(anonymous.statusCode).toBe(401);
  });
});

describe('POST /api/profile/password', () => {
  it('rejects a wrong current password', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/profile/password',
      headers: { cookie: adminCookie },
      payload: { currentPassword: 'wrong-password', newPassword: 'newsecret456' },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: { code: 'INVALID_CURRENT_PASSWORD', message: '当前密码错误，修改失败' },
    });
  });

  it('validates the new password strength', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/profile/password',
      headers: { cookie: adminCookie },
      payload: { currentPassword: 'secret123', newPassword: '123' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('rotates the session, revokes other sessions and switches the login password', async () => {
    const otherSession = await login('admin', 'secret123');
    const otherCookie = getSessionCookie(otherSession);

    const response = await app.inject({
      method: 'POST',
      url: '/api/profile/password',
      headers: { cookie: adminCookie },
      payload: { currentPassword: 'secret123', newPassword: 'newsecret456' },
    });

    expect(response.statusCode).toBe(200);
    expect((response.json() as UserResponse).user.username).toBe('admin');
    const newCookie = getSessionCookie(response);
    expect(newCookie).not.toBe(adminCookie);

    const oldSessionCheck = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: otherCookie },
    });
    expect(oldSessionCheck.statusCode).toBe(401);

    const previousCookieCheck = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: adminCookie },
    });
    expect(previousCookieCheck.statusCode).toBe(401);

    const rotatedCookieCheck = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: newCookie },
    });
    expect(rotatedCookieCheck.statusCode).toBe(200);

    const oldPasswordLogin = await login('admin', 'secret123');
    expect(oldPasswordLogin.statusCode).toBe(401);

    const newPasswordLogin = await login('admin', 'newsecret456');
    expect(newPasswordLogin.statusCode).toBe(200);
  });
});

describe('admin member management', () => {
  it('creates a member with a generated temporary password that can log in', async () => {
    const created = await createMember();
    expect(created.user.username).toBe('linxi');
    expect(created.user.displayName).toBe('林溪');
    expect(created.user.role).toBe('member');
    expect(created.user.isActive).toBe(true);
    expect(created.temporaryPassword).toHaveLength(12);

    const response = await login('linxi', created.temporaryPassword);
    expect(response.statusCode).toBe(200);
    expect((response.json() as UserResponse).user.username).toBe('linxi');
  });

  it('supports creating an admin and lists users without password hashes', async () => {
    const created = await createMember('second-admin', '第二管理员', 'admin');
    expect(created.user.role).toBe('admin');

    const list = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
    });

    expect(list.statusCode).toBe(200);
    const body = list.json() as { users: Array<Record<string, unknown>> };
    expect(body.users).toHaveLength(2);
    expect(body.users.map((user) => user.username).sort()).toEqual(['admin', 'second-admin']);
    for (const user of body.users) {
      expect(user).toHaveProperty('isActive');
      expect(user).toHaveProperty('createdAt');
      expect(user).toHaveProperty('updatedAt');
      expect(user).not.toHaveProperty('passwordHash');
    }
  });

  it('rejects duplicate usernames and invalid payloads', async () => {
    await createMember();

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: { username: 'linxi', displayName: '重名' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toEqual({
      error: { code: 'USERNAME_TAKEN', message: '登录名已存在' },
    });

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: { username: '-bad', displayName: '' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('denies admin endpoints to non-admin members', async () => {
    const member = await createMember();
    const memberLogin = await login('linxi', member.temporaryPassword);
    expect(memberLogin.statusCode).toBe(200);
    const memberCookie = getSessionCookie(memberLogin);

    const attempts = [
      app.inject({ method: 'GET', url: '/api/admin/users', headers: { cookie: memberCookie } }),
      app.inject({
        method: 'POST',
        url: '/api/admin/users',
        headers: { cookie: memberCookie },
        payload: { username: 'another', displayName: '另一位' },
      }),
      app.inject({
        method: 'PATCH',
        url: `/api/admin/users/${member.user.id}/status`,
        headers: { cookie: memberCookie },
        payload: { isActive: false },
      }),
      app.inject({
        method: 'POST',
        url: `/api/admin/users/${member.user.id}/reset-password`,
        headers: { cookie: memberCookie },
      }),
    ];

    for (const response of await Promise.all(attempts)) {
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({
        error: { code: 'FORBIDDEN', message: '需要管理员权限' },
      });
    }
  });

  it('disables a member, invalidates sessions at once and allows re-enabling', async () => {
    const member = await createMember();
    const memberLogin = await login('linxi', member.temporaryPassword);
    const memberCookie = getSessionCookie(memberLogin);

    const disable = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${member.user.id}/status`,
      headers: { cookie: adminCookie },
      payload: { isActive: false },
    });
    expect(disable.statusCode).toBe(200);
    expect((disable.json() as UserResponse).user.isActive).toBe(false);

    const existingSession = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: memberCookie },
    });
    expect(existingSession.statusCode).toBe(401);

    const blockedLogin = await login('linxi', member.temporaryPassword);
    expect(blockedLogin.statusCode).toBe(403);
    expect(blockedLogin.json()).toMatchObject({ error: { code: 'ACCOUNT_DISABLED' } });

    const enable = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${member.user.id}/status`,
      headers: { cookie: adminCookie },
      payload: { isActive: true },
    });
    expect(enable.statusCode).toBe(200);
    expect((enable.json() as UserResponse).user.isActive).toBe(true);

    const loginAgain = await login('linxi', member.temporaryPassword);
    expect(loginAgain.statusCode).toBe(200);
  });

  it('prevents an admin from disabling their own account and reports unknown users', async () => {
    const selfDisable = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${adminId}/status`,
      headers: { cookie: adminCookie },
      payload: { isActive: false },
    });
    expect(selfDisable.statusCode).toBe(400);
    expect(selfDisable.json()).toEqual({
      error: { code: 'CANNOT_DISABLE_SELF', message: '不能停用当前登录的账号' },
    });

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/01MA0000000000000000000000/status',
      headers: { cookie: adminCookie },
      payload: { isActive: false },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({
      error: { code: 'USER_NOT_FOUND', message: '用户不存在' },
    });

    const invalidBody = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${adminId}/status`,
      headers: { cookie: adminCookie },
      payload: { isActive: 'no' },
    });
    expect(invalidBody.statusCode).toBe(400);
    expect(invalidBody.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('resets a member password, revoking old sessions and old passwords', async () => {
    const member = await createMember();
    const memberLogin = await login('linxi', member.temporaryPassword);
    const memberCookie = getSessionCookie(memberLogin);

    const reset = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${member.user.id}/reset-password`,
      headers: { cookie: adminCookie },
    });
    expect(reset.statusCode).toBe(200);
    const body = reset.json() as UserResponse & { temporaryPassword: string };
    expect(body.user.id).toBe(member.user.id);
    expect(body.temporaryPassword).toHaveLength(12);

    const oldSession = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: memberCookie },
    });
    expect(oldSession.statusCode).toBe(401);

    const oldPassword = await login('linxi', member.temporaryPassword);
    expect(oldPassword.statusCode).toBe(401);

    const newPassword = await login('linxi', body.temporaryPassword);
    expect(newPassword.statusCode).toBe(200);

    const missing = await app.inject({
      method: 'POST',
      url: '/api/admin/users/01MA0000000000000000000000/reset-password',
      headers: { cookie: adminCookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'USER_NOT_FOUND' } });
  });
});
