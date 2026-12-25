export const ICON_DISPLAY_NAME_MAX_LENGTH = 40;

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
