import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createOrm, openSqliteDatabase, type SqliteDatabase } from '@src/server/db/client.js';
import { runMigrations } from '@src/server/db/migrate.js';
import { withImmediateTransaction } from '@src/server/db/transaction.js';

let dataDir: string;
let dbFile: string;
let sqlite: SqliteDatabase;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'rinova-db-'));
  dbFile = path.join(dataDir, 'rinova.db');
  sqlite = openSqliteDatabase(dbFile);
});

afterEach(() => {
  if (sqlite.open) {
    sqlite.close();
  }
  rmSync(dataDir, { recursive: true, force: true });
});

describe('openSqliteDatabase', () => {
  it('enables WAL, foreign keys and busy timeout', () => {
    expect(sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
  });

  it('exposes a Drizzle ORM instance', () => {
    const orm = createOrm(sqlite);
    expect(orm).toBeDefined();
  });
});

describe('runMigrations', () => {
  it('creates the migrations table on a fresh database using the bundled folder', () => {
    runMigrations(sqlite);
    const table = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
      .get() as { name: string } | undefined;
    expect(table?.name).toBe('__drizzle_migrations');
  });

  it('is idempotent when called repeatedly', () => {
    runMigrations(sqlite);
    expect(() => runMigrations(sqlite)).not.toThrow();
  });

  it('throws when the migrations folder has no journal', () => {
    expect(() => runMigrations(sqlite, path.join(dataDir, 'missing'))).toThrow();
  });
});

describe('withImmediateTransaction', () => {
  beforeEach(() => {
    sqlite.exec('CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)');
  });

  it('commits changes and returns the callback result', () => {
    const result = withImmediateTransaction(sqlite, () => {
      sqlite.prepare('INSERT INTO items (name) VALUES (?)').run('committed');
      return 'ok';
    });

    expect(result).toBe('ok');
    expect(sqlite.prepare('SELECT name FROM items').all()).toEqual([{ name: 'committed' }]);
  });

  it('rolls back changes when the callback throws', () => {
    expect(() =>
      withImmediateTransaction(sqlite, () => {
        sqlite.prepare('INSERT INTO items (name) VALUES (?)').run('rolled-back');
        throw new Error('boom');
      }),
    ).toThrow('boom');

    expect(sqlite.prepare('SELECT name FROM items').all()).toEqual([]);
  });

  it('acquires the write lock up front (BEGIN IMMEDIATE)', () => {
    const other = new Database(dbFile);
    other.pragma('busy_timeout = 0');
    let blocked = false;

    try {
      withImmediateTransaction(sqlite, () => {
        try {
          other.prepare('INSERT INTO items (name) VALUES (?)').run('concurrent');
        } catch (error) {
          blocked = (error as { code?: string }).code === 'SQLITE_BUSY';
        }
      });
    } finally {
      other.close();
    }

    expect(blocked).toBe(true);
  });
});
