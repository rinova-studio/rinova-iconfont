import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

export type SqliteDatabase = Database.Database;
export type OrmDatabase = BetterSQLite3Database<typeof schema>;

export function openSqliteDatabase(dbFile: string): SqliteDatabase {
  const sqlite = new Database(dbFile);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  return sqlite;
}

export function createOrm(sqlite: SqliteDatabase): OrmDatabase {
  return drizzle(sqlite, { schema });
}
