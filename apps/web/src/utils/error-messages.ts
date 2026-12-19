export const FRIENDLY_ERROR_MESSAGES: Record<string, string> = {
  ALL_SELECTED_SOURCES_DISABLED: '所选外部图标库已不可用，请重新选择来源后再检索',
  SOURCE_OFFLINE_UNAVAILABLE: '当前处于离线模式，无法访问外部在线图标库',
  SOURCE_DISABLED: '该图标库当前已停用',
  SOURCE_UNAVAILABLE: '外部图标库暂时无法访问，请检查网络或地址',
  SOURCE_TIMEOUT: '外部图标库响应超时，请稍后重试',
  SOURCE_ICON_NOT_FOUND: '该图标在外部库中已不存在或已下架',
  SOURCE_SEARCH_FAILED: '图标检索失败，请稍后重试',
  PROJECT_ARCHIVED: '项目已归档，当前仅支持只读浏览',
  PROJECT_PUBLISHING: '项目正在发布中，请稍候再试',
  PROJECT_NOT_ARCHIVED: '仅已归档项目支持永久删除',
  PROJECT_NAME_MISMATCH: '输入的项目名称与当前项目不一致',
  ICON_CONFLICT: '该图标已被其他成员更新，请刷新后重试',
  ICON_SLUG_CONFLICT: '英文标识已存在，请更换标识或选择覆盖替换',
  BATCH_SLUG_CONFLICT: '当前批次中存在重复的英文标识',
  SLUG_HISTORY_CONFIRMATION_REQUIRED: '该标识曾被使用，请确认后复用',
  DUPLICATE_GRAPHIC_CONFIRMATION_REQUIRED: '检测到相同图形，请确认后继续导入',
  UNICODE_EXHAUSTED: '可用字体编码已用尽，请将部分图标改为仅 SVG',
  SITE_RESTORING: '系统正在恢复备份，请稍后刷新重试',
  NETWORK_ERROR: '无法连接服务器，请检查网络后重试',
  FORBIDDEN: '当前账号没有执行该操作的权限',
  UNAUTHENTICATED: '登录状态已失效，请重新登录',
  ACCOUNT_DISABLED: '该账号已被停用，请联系管理员',
};

export function toFriendlyErrorMessage(
  code?: string | null,
  message?: string | null,
  fallback = '操作失败，请稍后重试',
): string {
  const trimmed = (message ?? '').trim();
  if (trimmed && !/^[A-Z][A-Z0-9_]{3,}$/.test(trimmed)) {
    return trimmed;
  }
  if (code && FRIENDLY_ERROR_MESSAGES[code]) {
    return FRIENDLY_ERROR_MESSAGES[code]!;
  }
  return fallback;
}
