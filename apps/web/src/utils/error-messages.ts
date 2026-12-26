import { ApiError } from '../api/client';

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
  COPY_SOURCE_NOT_FOUND: '来源图标已删除或不可访问',
  COPY_SOURCE_CHANGED: '来源图标已发生变化，请刷新预览后再复制',
  COPY_SAME_PROJECT: '来源与目标为同一项目，无需跨项目复制',
  AI_DISABLED: 'AI 图标创作服务未启用，请联系管理员配置后开启',
  AI_NOT_TESTED: 'AI 服务尚未通过连接与 SVG 合规测试',
  AI_INVALID_CONFIG: 'AI 服务配置不完整，请核对后重试',
  AI_INVALID_REQUEST: 'AI 创作仅支持单色图标生成与局部修改',
  AI_PROVIDER_ERROR: '上游 AI 服务暂时不可用，请稍后重试',
  AI_SVG_INVALID: '生成的 SVG 未通过安全或单色规范校验',
  AI_REGION_VIOLATION: '检测到选区外图形被越界修改，已保留原稿，请重新框选',
  AI_CONVERSATION_NOT_FOUND: '这段对话不存在或已被删除',
  AI_CONVERSATION_ARCHIVED: '这段对话已归档，恢复后才能继续',
  AI_CONVERSATION_BUSY: '这段对话正在处理，完成或停止后再试',
  AI_QUESTION_EXPIRED: '这个问题已经失效，请直接说明要求',
  API_TOKEN_NOT_FOUND: '访问令牌不存在或已撤销',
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

export function formatErrorMessage(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof ApiError) {
    return toFriendlyErrorMessage(error.code, error.message, fallback);
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return fallback;
}
