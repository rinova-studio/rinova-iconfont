import { describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  PLATFORM_CHANGE_CATEGORY_LABELS,
  PLATFORM_RELEASES,
  canMarkCurrentVersionRead,
  findReleaseNote,
  hasReleaseEntries,
  normalizeVersionTag,
  resolveInitialAboutVersion,
  type AboutInfoResponse,
} from '@src/shared/index.js';

describe('platform about and release notes', () => {
  it('includes a matching release entry with a fixed YYYY-MM-DD release date for APP_VERSION', () => {
    const current = findReleaseNote(APP_VERSION, PLATFORM_RELEASES);
    expect(current).toBeDefined();
    expect(current?.version).toBe(APP_VERSION);
    expect(current?.releasedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(hasReleaseEntries(current)).toBe(true);
  });

  it('uses plain user-facing language without developer jargon, internal IDs, or vague placeholders', () => {
    expect(PLATFORM_CHANGE_CATEGORY_LABELS).toEqual({
      added: '新增功能',
      improved: '体验优化',
      fixed: '问题修复',
    });

    const forbiddenPatterns = [
      /\b(POST|GET|PATCH|DELETE|HTTP|API|JSON|SQL|CSS|WOFF2|MCP|PAT|SHA-256|pnpm|commit|PR)\b/i,
      /\bD-M\d+-\d+\b/i,
      /\bT\d+-\d+\b/i,
      /^优化体验[。.]?$/,
      /^修复若干问题[。.]?$/,
    ];

    for (const release of PLATFORM_RELEASES) {
      expect(release.releasedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const entries = [...release.added, ...release.improved, ...release.fixed];
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.trim().length).toBeGreaterThanOrEqual(8);
        for (const pattern of forbiddenPatterns) {
          expect(entry).not.toMatch(pattern);
        }
      }
    }
  });

  it('normalizes optional leading v prefix when looking up release versions', () => {
    expect(normalizeVersionTag('v1.1.0')).toBe('1.1.0');
    expect(normalizeVersionTag(' V1.0.0 ')).toBe('1.0.0');
    expect(findReleaseNote('v1.0.0')?.releasedAt).toBe('2026-12-22');
  });

  it('resolves requested old version without forcing jump to current version', () => {
    expect(resolveInitialAboutVersion('1.0.0', '1.1.0', PLATFORM_RELEASES)).toBe('1.0.0');
    expect(resolveInitialAboutVersion('v1.0.0', '1.1.0', PLATFORM_RELEASES)).toBe('1.0.0');
    expect(resolveInitialAboutVersion(undefined, '1.1.0', PLATFORM_RELEASES)).toBe('1.1.0');
    expect(resolveInitialAboutVersion('9.9.9', '1.1.0', PLATFORM_RELEASES)).toBe('1.1.0');
  });

  it('only allows marking current version read when current update content is loaded and selected', () => {
    const info: AboutInfoResponse = {
      appName: 'Rinova Iconfont',
      currentVersion: '1.1.0',
      releasedAt: '2026-12-23',
      hasUnreadUpdate: true,
      lastReadVersion: null,
      releases: [...PLATFORM_RELEASES],
    };

    expect(canMarkCurrentVersionRead(null, '1.1.0')).toBe(false);
    expect(canMarkCurrentVersionRead(info, '1.0.0')).toBe(false);
    expect(canMarkCurrentVersionRead(info, '1.1.0')).toBe(true);
    expect(canMarkCurrentVersionRead({ ...info, hasUnreadUpdate: false }, '1.1.0')).toBe(false);
    expect(
      canMarkCurrentVersionRead(
        {
          ...info,
          releases: [
            {
              version: '1.1.0',
              releasedAt: '2026-12-23',
              summary: '',
              added: [],
              improved: [],
              fixed: [],
            },
          ],
        },
        '1.1.0',
      ),
    ).toBe(false);
  });
});
