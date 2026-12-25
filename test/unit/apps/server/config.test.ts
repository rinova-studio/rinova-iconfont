import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '@src/server/config.js';

describe('loadConfig', () => {
  it('uses documented defaults when env is empty', () => {
    const config = loadConfig({});
    expect(config.port).toBe(3000);
    expect(config.host).toBe('0.0.0.0');
    expect(config.dataDir).toBe(path.resolve('./data'));
    expect(config.sessionSecret).toBeUndefined();
    expect(config.sessionTtlHours).toBe(168);
    expect(config.offlineMode).toBe(false);
    expect(config.trustProxy).toBe(false);
    expect(config.publicOrigin).toBeUndefined();
    expect(config.maxUploadMb).toBe(50);
    expect(config.migrationsDir).toContain('drizzle');
    expect(config.webDistDir).toContain(path.join('web', 'dist'));
  });

  it('parses overrides from environment variables', () => {
    const config = loadConfig({
      PORT: '4100',
      HOST: '127.0.0.1',
      DATA_DIR: '/srv/rinova-data',
      SESSION_SECRET: 'configured-secret',
      SESSION_TTL_HOURS: '24',
      OFFLINE_MODE: 'true',
      TRUST_PROXY: '1',
      PUBLIC_ORIGIN: 'https://icons.example.com',
      MAX_UPLOAD_MB: '120',
    });

    expect(config.port).toBe(4100);
    expect(config.host).toBe('127.0.0.1');
    expect(config.dataDir).toBe('/srv/rinova-data');
    expect(config.sessionSecret).toBe('configured-secret');
    expect(config.sessionTtlHours).toBe(24);
    expect(config.offlineMode).toBe(true);
    expect(config.trustProxy).toBe(true);
    expect(config.publicOrigin).toBe('https://icons.example.com');
    expect(config.maxUploadMb).toBe(120);
  });

  it('resolves relative DATA_DIR against the working directory', () => {
    const config = loadConfig({ DATA_DIR: './custom-data' });
    expect(config.dataDir).toBe(path.resolve('./custom-data'));
  });

  it('treats empty strings as unset', () => {
    const config = loadConfig({
      PORT: '',
      HOST: '  ',
      DATA_DIR: '',
      SESSION_SECRET: '',
      SESSION_TTL_HOURS: '',
      OFFLINE_MODE: '',
      TRUST_PROXY: '',
      PUBLIC_ORIGIN: '',
      MAX_UPLOAD_MB: '',
    });

    expect(config.port).toBe(3000);
    expect(config.host).toBe('0.0.0.0');
    expect(config.dataDir).toBe(path.resolve('./data'));
    expect(config.sessionSecret).toBeUndefined();
    expect(config.sessionTtlHours).toBe(168);
    expect(config.offlineMode).toBe(false);
    expect(config.trustProxy).toBe(false);
    expect(config.publicOrigin).toBeUndefined();
    expect(config.maxUploadMb).toBe(50);
  });

  it('accepts false-like boolean values', () => {
    const config = loadConfig({ OFFLINE_MODE: '0', TRUST_PROXY: 'off' });
    expect(config.offlineMode).toBe(false);
    expect(config.trustProxy).toBe(false);
  });

  it('rejects an out-of-range PORT', () => {
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: '0' })).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });

  it('rejects non-positive SESSION_TTL_HOURS and MAX_UPLOAD_MB', () => {
    expect(() => loadConfig({ SESSION_TTL_HOURS: '0' })).toThrow(/SESSION_TTL_HOURS/);
    expect(() => loadConfig({ MAX_UPLOAD_MB: '-1' })).toThrow(/MAX_UPLOAD_MB/);
  });

  it('rejects invalid boolean values and PUBLIC_ORIGIN', () => {
    expect(() => loadConfig({ OFFLINE_MODE: 'maybe' })).toThrow(/OFFLINE_MODE/);
    expect(() => loadConfig({ PUBLIC_ORIGIN: 'not-a-url' })).toThrow(/PUBLIC_ORIGIN/);
  });
});
