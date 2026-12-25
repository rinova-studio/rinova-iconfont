import { iconSlugSchema } from '@rinova/shared';

export const ICON_DISPLAY_NAME_MAX_LENGTH = 40;
export const ICON_SLUG_MAX_LENGTH = 64;

/**
 * 规范化图标显示名称：去除首尾空白并限制最长 40 个字符。
 */
export function normalizeIconDisplayName(raw: string): string {
  return raw.trim().slice(0, ICON_DISPLAY_NAME_MAX_LENGTH);
}

/**
 * 解析界面展示用的显示名称；名称为空时回退至默认名称或英文标识。
 */
export function resolveIconDisplayName(
  displayName: string | null | undefined,
  fallback: string | null | undefined,
): string {
  const trimmed = (displayName ?? '').trim();
  if (trimmed) {
    return trimmed;
  }
  return (fallback ?? '').trim();
}

/**
 * 判断显示名称是否相对已保存值发生变化（忽略首尾空白差异）。
 */
export function isDisplayNameChanged(
  draftName: string,
  savedDisplayName: string | null | undefined,
): boolean {
  return normalizeIconDisplayName(draftName) !== normalizeIconDisplayName(savedDisplayName ?? '');
}

/**
 * 解析新建入库（如 AI 创作候选加入草稿）时的最终显示名称。
 * 若用户清空了名称，回退至候选初始名称或英文标识。
 */
export function resolveCommitDisplayName(
  draftName: string,
  initialName: string | null | undefined,
  slug: string,
): string {
  return (
    normalizeIconDisplayName(draftName) ||
    normalizeIconDisplayName(initialName ?? '') ||
    slug.slice(0, ICON_DISPLAY_NAME_MAX_LENGTH)
  );
}

/**
 * 规范化英文标识输入（去除首尾空白）。
 */
export function normalizeIconSlug(raw: string): string {
  return raw.trim();
}

/**
 * 判断英文标识是否相对已保存值发生变化（忽略首尾空白差异）。
 */
export function isIconSlugChanged(
  draftSlug: string,
  savedSlug: string | null | undefined,
): boolean {
  return normalizeIconSlug(draftSlug) !== normalizeIconSlug(savedSlug ?? '');
}

export interface ValidateIconSlugOptions {
  currentSlug?: string | null;
  existingSlugs: Iterable<string>;
  duplicateMessage?: string;
}

export type ValidateIconSlugResult =
  | { ok: true; slug: string }
  | { ok: false; error: string };

/**
 * 沿用共享 iconSlugSchema 做英文标识格式校验，并执行项目内重名检查。
 */
export function validateIconSlugEdit(
  draftSlug: string,
  options: ValidateIconSlugOptions,
): ValidateIconSlugResult {
  const parsed = iconSlugSchema.safeParse(draftSlug);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? '英文标识格式不合法',
    };
  }
  const normalizedCurrent = normalizeIconSlug(options.currentSlug ?? '');
  if (parsed.data !== normalizedCurrent) {
    const existingSet = new Set(options.existingSlugs);
    if (existingSet.has(parsed.data)) {
      return {
        ok: false,
        error: options.duplicateMessage ?? '英文标识已存在，请更换',
      };
    }
  }
  return { ok: true, slug: parsed.data };
}

export interface IndependentRenameInput {
  draftName: string;
  savedDisplayName: string;
  draftSlug: string;
  savedSlug: string;
  confirmHistoryReuse?: boolean;
}

export interface IndependentRenamePatch {
  displayName?: string;
  slug?: string;
  confirmHistoryReuse?: boolean;
}

/**
 * 仅输出实际发生改动的名称或标识字段，确保改一个字段时另一个保持原样。
 */
export function buildIndependentRenamePayload(
  input: IndependentRenameInput,
): IndependentRenamePatch {
  const patch: IndependentRenamePatch = {};
  if (isDisplayNameChanged(input.draftName, input.savedDisplayName)) {
    patch.displayName = normalizeIconDisplayName(input.draftName);
  }
  if (isIconSlugChanged(input.draftSlug, input.savedSlug)) {
    patch.slug = normalizeIconSlug(input.draftSlug);
    if (input.confirmHistoryReuse) {
      patch.confirmHistoryReuse = true;
    }
  }
  return patch;
}
