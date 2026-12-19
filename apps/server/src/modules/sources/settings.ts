import { eq } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { systemSettings } from '../../db/schema.js';

export const OFFLINE_SYNC_ENABLED_KEY = 'offline_sync_enabled';

export function getOfflineSyncEnabled(orm: OrmDatabase): boolean {
  const row = orm
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, OFFLINE_SYNC_ENABLED_KEY))
    .get();
  if (!row) {
    return true;
  }
  try {
    const parsed = JSON.parse(row.valueJson) as unknown;
    return typeof parsed === 'boolean' ? parsed : true;
  } catch {
    return true;
  }
}

export function setOfflineSyncEnabled(orm: OrmDatabase, enabled: boolean): boolean {
  const now = Date.now();
  const valueJson = JSON.stringify(enabled);
  const existing = orm
    .select({ key: systemSettings.key })
    .from(systemSettings)
    .where(eq(systemSettings.key, OFFLINE_SYNC_ENABLED_KEY))
    .get();
  if (existing) {
    orm
      .update(systemSettings)
      .set({ valueJson, updatedAt: now })
      .where(eq(systemSettings.key, OFFLINE_SYNC_ENABLED_KEY))
      .run();
  } else {
    orm
      .insert(systemSettings)
      .values({ key: OFFLINE_SYNC_ENABLED_KEY, valueJson, updatedAt: now })
      .run();
  }
  return enabled;
}
