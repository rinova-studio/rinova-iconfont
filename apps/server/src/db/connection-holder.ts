import { createOrm, type OrmDatabase, type SqliteDatabase } from './client.js';

export interface DatabaseConnection {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
}

export interface DatabaseConnectionHolder {
  readonly sqlite: SqliteDatabase;
  readonly orm: OrmDatabase;
  getCurrent(): DatabaseConnection;
  replace(nextSqlite: SqliteDatabase): void;
  closeCurrent(): void;
}

declare module 'fastify' {
  interface FastifyInstance {
    databaseHolder: DatabaseConnectionHolder;
  }
}

function createSqliteProxy(getCurrent: () => DatabaseConnection): SqliteDatabase {
  return new Proxy({} as SqliteDatabase, {
    get(_target, property) {
      const current = getCurrent().sqlite;
      const value: unknown = Reflect.get(current, property, current);
      if (typeof value !== 'function') {
        return value;
      }
      return (...args: unknown[]) => {
        const target = getCurrent().sqlite;
        const fn = Reflect.get(target, property, target) as (...fnArgs: unknown[]) => unknown;
        return fn.apply(target, args);
      };
    },
    set(_target, property, value) {
      const current = getCurrent().sqlite;
      return Reflect.set(current, property, value, current);
    },
    has(_target, property) {
      return property in getCurrent().sqlite;
    },
    ownKeys() {
      return Reflect.ownKeys(getCurrent().sqlite);
    },
    getOwnPropertyDescriptor(_target, property) {
      return Reflect.getOwnPropertyDescriptor(getCurrent().sqlite, property);
    },
  });
}

function createOrmProxy(getCurrent: () => DatabaseConnection): OrmDatabase {
  return new Proxy({} as OrmDatabase, {
    get(_target, property) {
      const current = getCurrent().orm;
      const value: unknown = Reflect.get(current, property, current);
      if (typeof value !== 'function') {
        return value;
      }
      return (...args: unknown[]) => {
        const target = getCurrent().orm;
        const fn = Reflect.get(target, property, target) as (...fnArgs: unknown[]) => unknown;
        return fn.apply(target, args);
      };
    },
    has(_target, property) {
      return property in getCurrent().orm;
    },
    ownKeys() {
      return Reflect.ownKeys(getCurrent().orm);
    },
    getOwnPropertyDescriptor(_target, property) {
      return Reflect.getOwnPropertyDescriptor(getCurrent().orm, property);
    },
  });
}

export function createDatabaseConnectionHolder(initial: SqliteDatabase): DatabaseConnectionHolder {
  let current: DatabaseConnection = {
    sqlite: initial,
    orm: createOrm(initial),
  };
  const getCurrent = () => current;
  const sqlite = createSqliteProxy(getCurrent);
  const orm = createOrmProxy(getCurrent);

  return {
    sqlite,
    orm,
    getCurrent() {
      return current;
    },
    replace(nextSqlite: SqliteDatabase) {
      current = {
        sqlite: nextSqlite,
        orm: createOrm(nextSqlite),
      };
    },
    closeCurrent() {
      const active = current.sqlite;
      if (active.open) {
        active.close();
      }
    },
  };
}
