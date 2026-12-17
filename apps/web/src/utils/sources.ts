import type {
  IconLibrarySourceKind,
  IconSourceItem,
  ImportBatchCommitResultItem,
  ImportSourceMetaInput,
  SourceIconItem,
  SourceSearchStatus,
  UpdateSearchScopeInput,
  UserSearchScopeResponse,
} from '@rinova/shared';
import { ApiError } from '../api/client';

export const PRIVACY_ACK_STORAGE_KEY = 'rinova.library.privacy-ack.v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function sourceKindLabel(kind: IconLibrarySourceKind): string {
  switch (kind) {
    case 'iconify':
      return 'Iconify 图标集';
    case 'custom_url':
      return '自定义在线 URL';
    case 'local_json':
      return '本地 JSON';
    case 'local_zip':
      return '本地 ZIP';
  }
}

export function sourceKindShortLabel(kind: IconLibrarySourceKind): string {
  switch (kind) {
    case 'iconify':
      return 'ICONIFY';
    case 'custom_url':
      return 'CUSTOM URL';
    case 'local_json':
      return 'LOCAL JSON';
    case 'local_zip':
      return 'LOCAL ZIP';
  }
}

export function isSourceLocal(
  source: Pick<IconSourceItem, 'kind' | 'localSynced' | 'activeSnapshotVer'>,
): boolean {
  if (source.kind === 'local_json' || source.kind === 'local_zip') {
    return true;
  }
  if (source.kind === 'iconify') {
    return source.localSynced && source.activeSnapshotVer > 0;
  }
  return false;
}

export function describeSourceSync(
  source: Pick<
    IconSourceItem,
    'kind' | 'localSynced' | 'activeSnapshotVer' | 'iconCount'
  >,
): string {
  if (isSourceLocal(source)) {
    return `本地可用 · 快照 v${source.activeSnapshotVer} · ${source.iconCount} 个图标`;
  }
  if (source.kind === 'iconify') {
    return '本地未同步 · 在线检索';
  }
  return '在线来源 · 不保留本地副本';
}

export function lastSyncStatusLabel(status: IconSourceItem['lastSyncStatus']): string {
  switch (status) {
    case 'idle':
      return '未同步';
    case 'syncing':
      return '同步中';
    case 'success':
      return '同步成功';
    case 'failed':
      return '同步失败';
  }
}

export function splitSourcesByPrivacy(
  sources: IconSourceItem[],
  selectedIds: string[],
): { local: IconSourceItem[]; remote: IconSourceItem[] } {
  const selected = new Set(selectedIds);
  const local: IconSourceItem[] = [];
  const remote: IconSourceItem[] = [];
  for (const source of sources) {
    if (!selected.has(source.id)) {
      continue;
    }
    if (isSourceLocal(source)) {
      local.push(source);
    } else {
      remote.push(source);
    }
  }
  return { local, remote };
}

export function parsePrivacyAck(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const ids: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && item && !ids.includes(item)) {
        ids.push(item);
      }
    }
    return ids;
  } catch {
    return [];
  }
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readPrivacyAck(storage?: StorageLike | null): string[] {
  const target = resolveStorage(storage);
  if (!target) {
    return [];
  }
  try {
    return parsePrivacyAck(target.getItem(PRIVACY_ACK_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function writePrivacyAck(
  ids: string[],
  storage?: StorageLike | null,
): string[] {
  const unique: string[] = [];
  for (const id of ids) {
    if (id && !unique.includes(id)) {
      unique.push(id);
    }
  }
  const target = resolveStorage(storage);
  if (target) {
    try {
      target.setItem(PRIVACY_ACK_STORAGE_KEY, JSON.stringify(unique));
    } catch {
      void 0;
    }
  }
  return unique;
}

export function recordPrivacyAck(
  existing: string[],
  acknowledged: string[],
  storage?: StorageLike | null,
): string[] {
  return writePrivacyAck([...existing, ...acknowledged], storage);
}

export function pendingExternalSources(
  sources: IconSourceItem[],
  selectedIds: string[],
  acknowledgedIds: string[],
): IconSourceItem[] {
  const acknowledged = new Set(acknowledgedIds);
  const selected = new Set(selectedIds);
  return sources.filter(
    (source) =>
      selected.has(source.id) &&
      !isSourceLocal(source) &&
      !acknowledged.has(source.id),
  );
}

export function normalizeSelectedSourceIds(
  ids: string[],
  enabledSources: IconSourceItem[],
): string[] {
  const enabled = new Set(enabledSources.map((source) => source.id));
  const result: string[] = [];
  for (const id of ids) {
    if (enabled.has(id) && !result.includes(id)) {
      result.push(id);
    }
  }
  return result;
}

export function toggleSourceSelection(
  current: string[],
  sourceId: string,
  checked: boolean,
  enabledSources: IconSourceItem[],
): string[] {
  const base = normalizeSelectedSourceIds(current, enabledSources);
  const enabled = new Set(enabledSources.map((source) => source.id));
  if (checked) {
    if (!enabled.has(sourceId) || base.includes(sourceId)) {
      return base;
    }
    return [...base, sourceId];
  }
  return base.filter((id) => id !== sourceId);
}

export function buildScopeUpdateInput(
  useTeamDefault: boolean,
  sourceIds: string[],
): UpdateSearchScopeInput {
  if (useTeamDefault) {
    return { useTeamDefault: true };
  }
  const unique: string[] = [];
  for (const id of sourceIds) {
    if (id && !unique.includes(id)) {
      unique.push(id);
    }
  }
  return { useTeamDefault: false, sourceIds: unique };
}

export function hasDisabledScopedSources(
  scope: UserSearchScopeResponse,
  enabledSources: IconSourceItem[],
): boolean {
  if (scope.useTeamDefault) {
    return false;
  }
  const enabled = new Set(enabledSources.map((source) => source.id));
  return scope.sourceIds.some((id) => !enabled.has(id));
}

export function scopeModeLabel(scope: UserSearchScopeResponse | null): string {
  if (!scope) {
    return '未加载';
  }
  return scope.useTeamDefault ? '团队默认范围' : '个人搜索范围';
}

export interface SourceFilterItem {
  sourceId: string;
  sourceCode: string;
  sourceName: string;
  count: number;
  status: 'ok' | 'error';
  message: string | null;
}

export function iconResultKey(icon: Pick<SourceIconItem, 'sourceId' | 'iconKey'>): string {
  return `${icon.sourceId}:${icon.iconKey}`;
}

export function buildSourceFilters(
  results: SourceIconItem[],
  statuses: SourceSearchStatus[],
): SourceFilterItem[] {
  const counts = new Map<string, number>();
  for (const icon of results) {
    counts.set(icon.sourceId, (counts.get(icon.sourceId) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const filters: SourceFilterItem[] = [];
  for (const status of statuses) {
    if (seen.has(status.sourceId)) {
      continue;
    }
    seen.add(status.sourceId);
    filters.push({
      sourceId: status.sourceId,
      sourceCode: status.sourceCode,
      sourceName: status.sourceName,
      count: counts.get(status.sourceId) ?? 0,
      status: status.status,
      message: status.message,
    });
  }
  for (const icon of results) {
    if (seen.has(icon.sourceId)) {
      continue;
    }
    seen.add(icon.sourceId);
    filters.push({
      sourceId: icon.sourceId,
      sourceCode: icon.sourceCode,
      sourceName: icon.sourceName,
      count: counts.get(icon.sourceId) ?? 0,
      status: 'ok',
      message: null,
    });
  }
  return filters;
}

export function filterIconsBySource(
  results: SourceIconItem[],
  sourceId: string | null,
): SourceIconItem[] {
  if (!sourceId) {
    return results;
  }
  return results.filter((icon) => icon.sourceId === sourceId);
}

export function mergeSourceIcons(
  existing: SourceIconItem[],
  incoming: SourceIconItem[],
): SourceIconItem[] {
  const seen = new Set(existing.map(iconResultKey));
  const merged = [...existing];
  for (const icon of incoming) {
    const key = iconResultKey(icon);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(icon);
    }
  }
  return merged;
}

export function replaceSourceIconResults(
  existing: SourceIconItem[],
  sourceId: string,
  incoming: SourceIconItem[],
): SourceIconItem[] {
  return mergeSourceIcons(
    existing.filter((icon) => icon.sourceId !== sourceId),
    incoming,
  );
}

export function statusesHaveMore(statuses: SourceSearchStatus[], limit: number): boolean {
  return statuses.some((status) => status.status === 'ok' && status.resultCount >= limit);
}

export type SourceErrorKind =
  | 'offline'
  | 'all_disabled'
  | 'maintenance'
  | 'forbidden'
  | 'generic';

export interface MappedSourceError {
  kind: SourceErrorKind;
  code: string;
  message: string;
  details?: unknown;
}

export function mapSourceError(
  error: unknown,
  fallback = '操作失败，请稍后重试',
): MappedSourceError {
  if (!(error instanceof ApiError)) {
    const message =
      error instanceof Error && error.message.trim() ? error.message : fallback;
    return { kind: 'generic', code: 'UNKNOWN', message };
  }
  if (error.code === 'ALL_SELECTED_SOURCES_DISABLED') {
    return {
      kind: 'all_disabled',
      code: error.code,
      message: error.message || '所选图标源均已停用，请重新选择搜索范围',
      details: error.details,
    };
  }
  if (error.code === 'SOURCE_OFFLINE_UNAVAILABLE') {
    return {
      kind: 'offline',
      code: error.code,
      message: error.message || '当前处于离线模式，无法访问外部图标源',
      details: error.details,
    };
  }
  if (error.code === 'SITE_RESTORING') {
    return {
      kind: 'maintenance',
      code: error.code,
      message: error.message || '站点正在恢复备份，请稍后刷新重试',
      details: error.details,
    };
  }
  if (error.code === 'FORBIDDEN' || error.status === 403) {
    return {
      kind: 'forbidden',
      code: error.code,
      message: error.message || '没有权限执行该操作',
      details: error.details,
    };
  }
  return {
    kind: 'generic',
    code: error.code,
    message: error.message || fallback,
    details: error.details,
  };
}

const SOURCE_FIELD_LABELS: Record<string, string> = {
  name: '名称',
  author: '作者',
  license: '许可',
  licenseUrl: '许可链接',
  homepageUrl: '主页地址',
  searchEndpoint: '搜索端点',
  iconEndpoint: '图标端点',
  sampleIcon: '样例图标',
  icons: '图标列表',
  prefix: '前缀',
  key: '图标标识',
  file: '文件',
  body: '图标内容',
  svg: 'SVG 源码',
  baseUrl: '图标库地址',
};

export function sourceFieldLabel(field: string): string {
  return SOURCE_FIELD_LABELS[field] ?? field;
}

const SOURCE_STAGE_LABELS: Record<string, string> = {
  manifest: '清单校验',
  search: '样例搜索',
  icon: '样例图标',
  parse: '文件解析',
  sanitize: '安全净化',
  archive: '压缩包解析',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function describeSourceErrorDetails(details: unknown): string[] {
  if (typeof details === 'string') {
    return details.trim() ? [details.trim()] : [];
  }
  if (Array.isArray(details)) {
    const lines: string[] = [];
    for (const entry of details) {
      if (!isRecord(entry)) {
        continue;
      }
      const message = typeof entry.message === 'string' ? entry.message : '';
      if (!message) {
        continue;
      }
      const path = typeof entry.path === 'string' ? entry.path : '';
      const field = typeof entry.field === 'string' ? entry.field : path;
      const label = field ? sourceFieldLabel(field) : '';
      const line = label ? `${label}：${message}` : message;
      if (!lines.includes(line)) {
        lines.push(line);
      }
    }
    return lines;
  }
  if (!isRecord(details)) {
    return [];
  }
  const lines: string[] = [];
  const push = (line: string): void => {
    if (line && !lines.includes(line)) {
      lines.push(line);
    }
  };
  if (typeof details.stage === 'string' && details.stage) {
    push(`阶段：${SOURCE_STAGE_LABELS[details.stage] ?? details.stage}`);
  }
  if (Array.isArray(details.missingFields)) {
    const fields = details.missingFields
      .filter((field): field is string => typeof field === 'string' && field.length > 0)
      .map(sourceFieldLabel);
    if (fields.length > 0) {
      push(`缺少必要字段：${fields.join('、')}`);
    }
  }
  if (Array.isArray(details.issues)) {
    for (const issue of details.issues) {
      if (!isRecord(issue)) {
        continue;
      }
      const message = typeof issue.message === 'string' ? issue.message : '';
      const prefixParts: string[] = [];
      if (typeof issue.iconKey === 'string' && issue.iconKey) {
        prefixParts.push(`图标 ${issue.iconKey}`);
      }
      if (typeof issue.file === 'string' && issue.file) {
        prefixParts.push(`文件 ${issue.file}`);
      }
      if (typeof issue.field === 'string' && issue.field) {
        prefixParts.push(sourceFieldLabel(issue.field));
      }
      if (prefixParts.length > 0 && message) {
        push(`${prefixParts.join(' / ')}：${message}`);
      } else if (message) {
        push(message);
      } else if (prefixParts.length > 0) {
        push(prefixParts.join(' / '));
      }
    }
  }
  if (Array.isArray(details.missingFiles)) {
    const files = details.missingFiles.filter(
      (file): file is string => typeof file === 'string' && file.length > 0,
    );
    if (files.length > 0) {
      push(`缺少文件：${files.join('、')}`);
    }
  }
  if (typeof details.iconKey === 'string' && details.iconKey) {
    push(`图标标识：${details.iconKey}`);
  }
  if (typeof details.file === 'string' && details.file) {
    push(`涉及文件：${details.file}`);
  }
  if (typeof details.entry === 'string' && details.entry) {
    push(`问题条目：${details.entry}`);
  }
  if (typeof details.reason === 'string' && details.reason) {
    push(`原因：${details.reason}`);
  }
  if (typeof details.svgCode === 'string' && details.svgCode) {
    push(`SVG 错误码：${details.svgCode}`);
  }
  if (typeof details.url === 'string' && details.url) {
    push(`请求地址：${details.url}`);
  }
  if (typeof details.status === 'number') {
    push(`响应状态：${details.status}`);
  }
  if (typeof details.maxUploadMb === 'number') {
    push(`文件大小上限：${details.maxUploadMb} MB`);
  }
  return lines;
}

export function suggestSlugFromIconKey(iconKey: string): string {
  const normalized = iconKey
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  let slug = normalized || 'icon';
  if (!/^[a-z]/.test(slug)) {
    slug = `icon-${slug}`;
  }
  if (slug.length > 64) {
    slug = slug.slice(0, 64).replace(/-+$/g, '') || 'icon';
  }
  return slug;
}

export function defaultDisplayNameForIcon(icon: SourceIconItem): string {
  const candidate = (icon.displayName || icon.iconName || icon.iconKey).trim();
  return candidate.slice(0, 40);
}

export function suggestKeywordsForIcon(icon: SourceIconItem): string[] {
  const tokens: string[] = [];
  const push = (value: string): void => {
    const trimmed = value.trim().slice(0, 30);
    if (trimmed && !tokens.includes(trimmed) && tokens.length < 20) {
      tokens.push(trimmed);
    }
  };
  for (const part of icon.iconKey.split(/[^A-Za-z0-9㐀-鿿]+/u)) {
    if (part) {
      push(part.toLowerCase());
    }
  }
  if (icon.displayName && icon.displayName !== icon.iconKey) {
    push(icon.displayName);
  }
  return tokens;
}

function sliceText(value: string | null | undefined, max: number): string | undefined {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

export function buildSourceMeta(icon: SourceIconItem): ImportSourceMetaInput {
  const meta: ImportSourceMetaInput = {
    kind: icon.sourceKind,
    sourceName: sliceText(icon.sourceName, 120) ?? '未知来源',
    originalId: sliceText(icon.originalId || icon.iconKey, 200) ?? icon.iconKey,
    license: sliceText(icon.license, 120) ?? '未声明许可',
  };
  const collectionName = sliceText(icon.collectionName, 120);
  if (collectionName) {
    meta.collectionName = collectionName;
  }
  const author = sliceText(icon.author, 120);
  if (author) {
    meta.author = author;
  }
  const licenseUrl = sliceText(icon.licenseUrl, 500);
  if (licenseUrl) {
    meta.licenseUrl = licenseUrl;
  }
  const sourceUrl = sliceText(icon.sourceUrl, 500);
  if (sourceUrl) {
    meta.sourceUrl = sourceUrl;
  }
  return meta;
}

export interface SourceIconGroup {
  sourceId: string;
  sourceName: string;
  icons: SourceIconItem[];
}

export function groupIconsBySource(items: SourceIconItem[]): SourceIconGroup[] {
  const groups = new Map<string, SourceIconGroup>();
  for (const item of items) {
    let group = groups.get(item.sourceId);
    if (!group) {
      group = { sourceId: item.sourceId, sourceName: item.sourceName, icons: [] };
      groups.set(item.sourceId, group);
    }
    group.icons.push(item);
  }
  return Array.from(groups.values());
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  if (size < 1) {
    return [items];
  }
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

export interface ImportOutcomeSummary {
  created: number;
  replaced: number;
  skipped: number;
  total: number;
}

export function summarizeCommitResults(
  results: ImportBatchCommitResultItem[],
): ImportOutcomeSummary {
  let created = 0;
  let replaced = 0;
  let skipped = 0;
  for (const result of results) {
    if (result.status === 'created') {
      created += 1;
    } else if (result.status === 'replaced') {
      replaced += 1;
    } else {
      skipped += 1;
    }
  }
  return { created, replaced, skipped, total: results.length };
}

export function skipReasonLabel(reason: string | undefined): string {
  switch (reason) {
    case 'USER_SKIPPED':
      return '已跳过';
    case 'SLUG_CONFLICT':
      return '英文标识已存在';
    case 'DUPLICATE_GRAPHIC':
      return '检测到相同图形，需确认后继续';
    case 'HISTORY_REUSE_UNCONFIRMED':
      return '复用历史标识需确认';
    default:
      return reason || '未导入';
  }
}

export function describeCommitResult(result: ImportBatchCommitResultItem): string {
  if (result.status === 'created') {
    return result.message ?? '已导入';
  }
  if (result.status === 'replaced') {
    return result.message ?? '已覆盖导入';
  }
  return result.message ?? skipReasonLabel(result.reason);
}

export interface ImportFieldIssue {
  index: number;
  field: string;
  message: string;
}

export function parseImportValidationIssues(details: unknown): ImportFieldIssue[] {
  if (!Array.isArray(details)) {
    return [];
  }
  const issues: ImportFieldIssue[] = [];
  for (const entry of details) {
    if (!isRecord(entry)) {
      continue;
    }
    const path = String(entry.path ?? '');
    const match = /^items\.(\d+)\.(\w+)$/.exec(path);
    if (!match) {
      continue;
    }
    issues.push({
      index: Number(match[1]),
      field: match[2] ?? 'general',
      message: typeof entry.message === 'string' ? entry.message : '参数不合法',
    });
  }
  return issues;
}
