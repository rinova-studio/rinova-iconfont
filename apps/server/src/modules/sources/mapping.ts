import type { IconSourceItem, SourceIconItem } from './types.js';
import { iconSources, sourceIcons } from '../../db/schema.js';

export type IconSourceRow = typeof iconSources.$inferSelect;
export type SourceIconRow = typeof sourceIcons.$inferSelect;

export function parseSourceConfig(json: string | null | undefined): Record<string, unknown> {
  if (!json) {
    return {};
  }
  try {
    const parsed = JSON.parse(json) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return {};
  }
  return {};
}

export function serializeSourceConfig(config: Record<string, unknown>): string {
  return JSON.stringify(config ?? {});
}

export function mapSourceRow(row: IconSourceRow): IconSourceItem {
  return {
    id: row.id,
    kind: row.kind,
    code: row.code,
    name: row.name,
    author: row.author,
    license: row.license,
    licenseUrl: row.licenseUrl,
    homepageUrl: row.homepageUrl,
    enabled: row.enabled,
    isDefaultScope: row.isDefaultScope,
    config: parseSourceConfig(row.configJson),
    localSynced: row.localSynced,
    activeSnapshotVer: row.activeSnapshotVer,
    iconCount: row.iconCount,
    syncScheduleEnabled: row.syncScheduleEnabled,
    syncCronExpr: row.syncCronExpr,
    nextSyncAt: row.nextSyncAt,
    lastSyncStatus: row.lastSyncStatus,
    lastSyncAt: row.lastSyncAt,
    lastSyncError: row.lastSyncError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function readConfigString(config: Record<string, unknown>, key: string): string | null {
  const value = config[key];
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function resolveSourcePrefix(source: IconSourceItem): string | null {
  const fromConfig = readConfigString(source.config, 'prefix');
  if (fromConfig) {
    return fromConfig;
  }
  if (source.kind === 'iconify' && source.code.startsWith('iconify:')) {
    const prefix = source.code.slice('iconify:'.length).trim();
    return prefix.length > 0 ? prefix : null;
  }
  return null;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

export function buildSourceSvg(
  row: Pick<SourceIconRow, 'svgBody' | 'width' | 'height' | 'viewBox'>,
): string {
  const body = row.svgBody.trim();
  if (/^<svg[\s>]/i.test(body)) {
    return row.svgBody;
  }
  const viewBox = row.viewBox.trim() || `0 0 ${row.width} ${row.height}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escapeAttribute(viewBox)}" width="${row.width}" height="${row.height}">${row.svgBody}</svg>`;
}

export function resolveSourceUrl(source: IconSourceItem): string | null {
  const fromConfig = readConfigString(source.config, 'sourceUrl');
  return fromConfig ?? source.homepageUrl ?? null;
}

export function resolveCollectionName(source: IconSourceItem): string | null {
  const fromConfig = readConfigString(source.config, 'collectionName');
  if (fromConfig) {
    return fromConfig;
  }
  if (source.kind === 'iconify') {
    return readConfigString(source.config, 'iconifyName') ?? source.name;
  }
  return null;
}

export function resolveOriginalId(source: IconSourceItem, iconKey: string): string {
  if (iconKey.includes(':')) {
    return iconKey;
  }
  const prefix = resolveSourcePrefix(source);
  return prefix ? `${prefix}:${iconKey}` : iconKey;
}

export function mapSourceIconRow(row: SourceIconRow, source: IconSourceItem): SourceIconItem {
  const licenseOverride = row.licenseOverride?.trim();
  return {
    sourceId: source.id,
    sourceCode: source.code,
    sourceKind: source.kind,
    sourceName: source.name,
    iconKey: row.iconKey,
    iconName: row.iconKey,
    displayName: row.displayName.trim() || row.iconKey,
    svg: buildSourceSvg(row),
    width: row.width,
    height: row.height,
    viewBox: row.viewBox,
    author: source.author,
    license: licenseOverride || source.license,
    licenseUrl: source.licenseUrl,
    sourceUrl: resolveSourceUrl(source),
    collectionName: resolveCollectionName(source),
    originalId: resolveOriginalId(source, row.iconKey),
    local: true,
  };
}
