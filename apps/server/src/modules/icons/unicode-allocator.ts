import { and, asc, eq } from 'drizzle-orm';
import type { OrmDatabase } from '../../db/client.js';
import { projectUnicodes } from '../../db/schema.js';

export const UNICODE_START = 0xe001;
export const UNICODE_END = 0xf8ff;
export const UNICODE_RANGE_LABEL = 'E001–F8FF';
export const UNICODE_CAPACITY = UNICODE_END - UNICODE_START + 1;

export class UnicodeExhaustedError extends Error {
  readonly requested: number;
  readonly available: number;
  readonly missing: number;

  constructor(requested: number, available: number) {
    super(`可用 Unicode 编码不足：需要 ${requested} 个，仅剩 ${available} 个`);
    this.name = 'UnicodeExhaustedError';
    this.requested = requested;
    this.available = available;
    this.missing = Math.max(0, requested - available);
  }
}

function loadUsedCodepoints(orm: OrmDatabase, projectId: string): Set<number> {
  const rows = orm
    .select({ codepoint: projectUnicodes.codepoint })
    .from(projectUnicodes)
    .where(eq(projectUnicodes.projectId, projectId))
    .orderBy(asc(projectUnicodes.codepoint))
    .all();
  return new Set(rows.map((row) => row.codepoint));
}

function collectFreeCodepoints(used: Set<number>, needed: number): number[] {
  const free: number[] = [];
  for (let code = UNICODE_START; code <= UNICODE_END && free.length < needed; code += 1) {
    if (!used.has(code)) {
      free.push(code);
    }
  }
  return free;
}

export function allocateUnicode(
  orm: OrmDatabase,
  projectId: string,
  iconId: string,
  slug: string,
  now: number = Date.now(),
): number {
  const used = loadUsedCodepoints(orm, projectId);
  const [code] = collectFreeCodepoints(used, 1);
  if (code === undefined) {
    throw new UnicodeExhaustedError(1, 0);
  }
  orm
    .insert(projectUnicodes)
    .values({
      projectId,
      codepoint: code,
      iconId,
      firstSlug: slug,
      allocatedAt: now,
    })
    .run();
  return code;
}

export function allocateUnicodes(
  orm: OrmDatabase,
  projectId: string,
  requests: Array<{ iconId: string; slug: string }>,
  now: number = Date.now(),
): number[] {
  if (requests.length === 0) {
    return [];
  }
  const used = loadUsedCodepoints(orm, projectId);
  const free = collectFreeCodepoints(used, requests.length);
  if (free.length < requests.length) {
    throw new UnicodeExhaustedError(requests.length, free.length);
  }
  const allocated: number[] = [];
  requests.forEach((request, index) => {
    const code = free[index]!;
    orm
      .insert(projectUnicodes)
      .values({
        projectId,
        codepoint: code,
        iconId: request.iconId,
        firstSlug: request.slug,
        allocatedAt: now,
      })
      .run();
    allocated.push(code);
  });
  return allocated;
}

export function detachUnicodeFromIcon(
  orm: OrmDatabase,
  projectId: string,
  iconId: string,
): void {
  orm
    .update(projectUnicodes)
    .set({ iconId: null })
    .where(
      and(eq(projectUnicodes.projectId, projectId), eq(projectUnicodes.iconId, iconId)),
    )
    .run();
}
