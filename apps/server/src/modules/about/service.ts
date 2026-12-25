import {
  APP_NAME,
  APP_VERSION,
  ERROR_CODES,
  PLATFORM_RELEASES,
  findReleaseNote,
  normalizeVersionTag,
  type AboutInfoResponse,
  type AboutStatusResponse,
  type MarkReleaseReadResponse,
  type PlatformReleaseNote,
} from '@rinova/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { userReleaseReads } from '../../db/schema.js';
import { AppError } from '../../errors.js';

export interface AboutService {
  getStatus(userId: string): AboutStatusResponse;
  getAbout(userId: string): AboutInfoResponse;
  markRead(userId: string, version: string): MarkReleaseReadResponse;
}

export interface AboutServiceDeps {
  orm: OrmDatabase;
  currentVersion?: string;
  releases?: readonly PlatformReleaseNote[];
  now?: () => number;
}

export function createAboutService(deps: AboutServiceDeps): AboutService {
  const { orm } = deps;
  const currentVersion = normalizeVersionTag(deps.currentVersion ?? APP_VERSION) || APP_VERSION;
  const releases = deps.releases ?? PLATFORM_RELEASES;
  const nowFn = deps.now ?? (() => Date.now());

  function resolveReleasedAt(): string {
    return findReleaseNote(currentVersion, releases)?.releasedAt ?? '';
  }

  function hasReadVersion(userId: string, version: string): boolean {
    const row = orm
      .select({ version: userReleaseReads.version })
      .from(userReleaseReads)
      .where(and(eq(userReleaseReads.userId, userId), eq(userReleaseReads.version, version)))
      .get();
    return row !== undefined;
  }

  function getLastReadVersion(userId: string): string | null {
    const row = orm
      .select({ version: userReleaseReads.version })
      .from(userReleaseReads)
      .where(eq(userReleaseReads.userId, userId))
      .orderBy(desc(userReleaseReads.readAt), desc(userReleaseReads.version))
      .limit(1)
      .get();
    return row?.version ?? null;
  }

  function getStatus(userId: string): AboutStatusResponse {
    return {
      appName: APP_NAME,
      currentVersion,
      releasedAt: resolveReleasedAt(),
      hasUnreadUpdate: !hasReadVersion(userId, currentVersion),
      lastReadVersion: getLastReadVersion(userId),
    };
  }

  return {
    getStatus,

    getAbout(userId: string): AboutInfoResponse {
      return {
        ...getStatus(userId),
        releases: releases.map((item) => ({
          ...item,
          added: [...item.added],
          improved: [...item.improved],
          fixed: [...item.fixed],
        })),
      };
    },

    markRead(userId: string, rawVersion: string): MarkReleaseReadResponse {
      const release = findReleaseNote(rawVersion, releases);
      if (!release) {
        throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '未知的平台版本号', [
          { path: 'version', message: '未找到对应的平台版本记录' },
        ]);
      }

      const normalized = normalizeVersionTag(release.version);
      orm
        .insert(userReleaseReads)
        .values({
          userId,
          version: normalized,
          readAt: nowFn(),
        })
        .onConflictDoNothing()
        .run();

      return {
        readVersion: normalized,
        hasUnreadUpdate: !hasReadVersion(userId, currentVersion),
        lastReadVersion: getLastReadVersion(userId),
      };
    },
  };
}
