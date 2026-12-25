import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveSessionSecret } from '@src/server/storage/secret.js';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-secret-'));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('resolveSessionSecret', () => {
  it('prefers the configured SESSION_SECRET without creating .secret', () => {
    expect(resolveSessionSecret(dataDir, 'configured-secret')).toBe('configured-secret');
    expect(() => statSync(path.join(dataDir, '.secret'))).toThrow();
  });

  it('generates a 32-byte hex secret on first run with 0600 permissions', () => {
    const secret = resolveSessionSecret(dataDir);
    const secretFile = path.join(dataDir, '.secret');

    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(secretFile, 'utf8')).toBe(secret);
    expect(statSync(secretFile).mode & 0o777).toBe(0o600);
  });

  it('reuses the persisted secret on later runs', () => {
    const first = resolveSessionSecret(dataDir);
    const second = resolveSessionSecret(dataDir);
    expect(second).toBe(first);
  });

  it('regenerates when the persisted secret file is empty', () => {
    const secretFile = path.join(dataDir, '.secret');
    writeFileSync(secretFile, '  \n');

    const secret = resolveSessionSecret(dataDir);

    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(secretFile, 'utf8')).toBe(secret);
    expect(statSync(secretFile).mode & 0o777).toBe(0o600);
  });

  it('creates missing data directories before writing .secret', () => {
    const nested = path.join(dataDir, 'nested', 'data');
    const secret = resolveSessionSecret(nested);

    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(path.join(nested, '.secret'), 'utf8')).toBe(secret);
  });
});
