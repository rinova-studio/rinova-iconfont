import type { SqliteDatabase } from './client.js';

export function withImmediateTransaction<T>(sqlite: SqliteDatabase, fn: () => T): T {
  return sqlite.transaction(fn).immediate();
}
