import {
  FONT_CONFIG_FIELD_LABELS,
  ICON_CHANGE_CATEGORIES,
  RELEASE_CHANGE_CATEGORY_LABELS,
  validateReleaseVersion,
  type FontConfig,
  type FontFormat,
  type InvalidReferenceItem,
  type InvalidReferenceType,
  type RecommendedVersion,
  type ReleaseChangeItem,
  type ReleaseConfigChangeItem,
  type ReleaseDetail,
  type ReleaseIconItem,
  type ReleasePreviewResponse,
} from '@rinova/shared';
import { ApiError } from '../api/client';
import { formatDateTime, formatUnicode } from './format';
import { formatTransformSummary } from './preview';

export interface PublishVersionCheck {
  ok: boolean;
  version: string;
  conflict: boolean;
  errorCode: 'VALIDATION_ERROR' | 'VERSION_ALREADY_EXISTS' | null;
  message: string | null;
}

export function validatePublishVersionInput(
  input: string,
  recommended?: RecommendedVersion | null,
): PublishVersionCheck {
  const validation = validateReleaseVersion(input);
  if (!validation.ok) {
    return validation;
  }
  if (
    recommended &&
    recommended.conflict &&
    validation.version === recommended.version.trim()
  ) {
    return {
      ok: false,
      version: validation.version,
      conflict: true,
      errorCode: 'VERSION_ALREADY_EXISTS',
      message: recommended.message ?? `版本号「${validation.version}」已被本项目使用，请修改后重试`,
    };
  }
  return validation;
}

export function getPublishBlockers(preview: ReleasePreviewResponse | null): string[] {
  if (!preview) {
    return ['尚未加载发布预览'];
  }
  const blockers: string[] = [];
  if (preview.diff.iconStats.draftIconCount <= 0) {
    blockers.push('项目草稿没有任何图标，无法发布');
  }
  if (!preview.diff.isFirstRelease && !preview.diff.hasChanges) {
    blockers.push('当前草稿与最新版本一致，没有可发布变更');
  }
  return blockers;
}

export type PublishErrorKind =
  | 'draft-changed'
  | 'version-conflict'
  | 'validation'
  | 'archived'
  | 'publishing'
  | 'compile-failed'
  | 'empty'
  | 'no-changes'
  | 'breaking-confirmation'
  | 'signed-out'
  | 'unknown';

export interface PublishErrorFailure {
  iconId: string;
  slug: string;
  reason: string;
}

export interface PublishErrorInfo {
  kind: PublishErrorKind;
  message: string;
  versionError: string | null;
  failures: PublishErrorFailure[];
  currentDraftRevision: number | null;
  breakingChanges: InvalidReferenceItem[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseFailures(details: unknown): PublishErrorFailure[] {
  if (!isRecord(details) || !Array.isArray(details.failures)) {
    return [];
  }
  const failures: PublishErrorFailure[] = [];
  for (const item of details.failures) {
    if (!isRecord(item)) {
      continue;
    }
    failures.push({
      iconId: typeof item.iconId === 'string' ? item.iconId : '',
      slug: typeof item.slug === 'string' ? item.slug : '',
      reason: typeof item.reason === 'string' ? item.reason : '编译失败',
    });
  }
  return failures;
}

function parseVersionValidationMessage(details: unknown): string | null {
  if (!Array.isArray(details)) {
    return null;
  }
  for (const issue of details) {
    if (!isRecord(issue)) {
      continue;
    }
    if (String(issue.path ?? '') === 'version') {
      return typeof issue.message === 'string' ? issue.message : '版本号格式不合法';
    }
  }
  return null;
}

export function mapPublishError(error: unknown): PublishErrorInfo {
  const empty: PublishErrorInfo = {
    kind: 'unknown',
    message: '发布失败，请稍后重试',
    versionError: null,
    failures: [],
    currentDraftRevision: null,
    breakingChanges: [],
  };
  if (!(error instanceof ApiError)) {
    if (error instanceof Error && error.message) {
      return { ...empty, message: error.message };
    }
    return empty;
  }
  const message = error.message || empty.message;
  switch (error.code) {
    case 'DRAFT_CHANGED': {
      const details = error.details;
      const currentDraftRevision =
        isRecord(details) && typeof details.currentDraftRevision === 'number'
          ? details.currentDraftRevision
          : null;
      return {
        ...empty,
        kind: 'draft-changed',
        message: message || '草稿已被其他成员修改，请重新核对后再发布',
        currentDraftRevision,
      };
    }
    case 'VERSION_ALREADY_EXISTS':
      return {
        ...empty,
        kind: 'version-conflict',
        message,
        versionError: message,
      };
    case 'VALIDATION_ERROR': {
      const versionError = parseVersionValidationMessage(error.details);
      return {
        ...empty,
        kind: 'validation',
        message,
        versionError,
      };
    }
    case 'PROJECT_ARCHIVED':
      return { ...empty, kind: 'archived', message };
    case 'PROJECT_PUBLISHING':
      return { ...empty, kind: 'publishing', message };
    case 'EMPTY_RELEASE':
      return { ...empty, kind: 'empty', message };
    case 'NO_RELEASE_CHANGES':
      return { ...empty, kind: 'no-changes', message };
    case 'BREAKING_REFERENCES_CONFIRMATION_REQUIRED': {
      const breakingChanges =
        isRecord(error.details) && Array.isArray(error.details.breakingChanges)
          ? (error.details.breakingChanges as InvalidReferenceItem[])
          : [];
      return {
        ...empty,
        kind: 'breaking-confirmation',
        message,
        breakingChanges,
      };
    }
    case 'RELEASE_COMPILE_FAILED':
      return {
        ...empty,
        kind: 'compile-failed',
        message: message || '发布编译失败，请修正后重试',
        failures: parseFailures(error.details),
      };
    case 'UNAUTHENTICATED':
      return { ...empty, kind: 'signed-out', message };
    default:
      return { ...empty, message };
  }
}

export function formatConfigChangeValue(value: string | FontFormat[] | null | undefined): string {
  if (value === null || value === undefined) {
    return '（未设置）';
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? value.map((item) => item.toUpperCase()).join(' / ') : '（无）';
  }
  return value.trim() === '' ? '（空）' : value;
}

function modeLabel(mode: string | null | undefined): string {
  if (mode === 'font') {
    return '字体图标';
  }
  if (mode === 'svg-only') {
    return '仅 SVG';
  }
  return '—';
}

export interface ChangeDescription {
  categoryLabel: string;
  subject: string;
  detail: string;
}

export function describeChangeItem(change: ReleaseChangeItem): ChangeDescription {
  const categoryLabel = RELEASE_CHANGE_CATEGORY_LABELS[change.category] ?? change.category;
  const subjectName = change.displayName || change.slug;
  const subject = `${subjectName}（${change.slug}）`;
  switch (change.category) {
    case 'added':
      return {
        categoryLabel,
        subject,
        detail:
          change.mode === 'font'
            ? '新增字体图标，参与字体生成'
            : '新增仅 SVG 图标，不生成字体字形',
      };
    case 'replaced':
      return { categoryLabel, subject, detail: '图形已替换为新 SVG' };
    case 'transformed': {
      const oldText = change.oldTransform ? formatTransformSummary(change.oldTransform) : '默认';
      const newText = change.newTransform ? formatTransformSummary(change.newTransform) : '默认';
      return { categoryLabel, subject, detail: `图形调整：${oldText} → ${newText}` };
    }
    case 'renamed':
      return {
        categoryLabel,
        subject: `${change.oldSlug ?? '—'} → ${change.slug}`,
        detail:
          change.oldClassName && change.className
            ? `Class：${change.oldClassName} → ${change.className}`
            : `英文标识由「${change.oldSlug ?? '—'}」改为「${change.slug}」`,
      };
    case 'metadata_updated': {
      const fields = change.metadataFields ?? [];
      const parts: string[] = [];
      if (fields.includes('display_name')) {
        parts.push(`显示名称「${change.oldDisplayName ?? '—'}」→「${change.displayName}」`);
      }
      if (fields.includes('keywords')) {
        parts.push(
          `关键词「${(change.oldKeywords ?? []).join('、') || '无'}」→「${(change.newKeywords ?? []).join('、') || '无'}」`,
        );
      }
      if (fields.includes('group')) {
        parts.push(
          `分组「${change.oldGroupName ?? '未分组'}」→「${change.newGroupName ?? '未分组'}」`,
        );
      }
      return {
        categoryLabel,
        subject,
        detail: parts.length > 0 ? parts.join('；') : '显示名称、关键词或分组已修改',
      };
    }
    case 'mode_changed':
      return {
        categoryLabel,
        subject,
        detail: `用途：${modeLabel(change.oldMode)} → ${modeLabel(change.mode)}`,
      };
    case 'deleted':
      return {
        categoryLabel,
        subject,
        detail:
          change.oldMode === 'font'
            ? '已删除原字体图标（原 Class 与 Unicode 引用失效）'
            : '已删除仅 SVG 图标',
      };
    default:
      return { categoryLabel, subject, detail: '' };
  }
}

export function formatConfigChangeDetail(change: ReleaseConfigChangeItem): string {
  const label = change.label || FONT_CONFIG_FIELD_LABELS[change.field] || change.field;
  return `${label}：${formatConfigChangeValue(change.oldValue)} → ${formatConfigChangeValue(change.newValue)}`;
}

export function formatModifier(name: string | null | undefined, time: number | null | undefined): string {
  const who = name && name.trim() ? name : '未知成员';
  const when = typeof time === 'number' && Number.isFinite(time) ? formatDateTime(time) : '时间未知';
  return `最后修改：${who} · ${when}`;
}

export function formatIconRefs(change: ReleaseChangeItem): { oldRef: string | null; newRef: string | null } {
  const oldParts = [change.oldClassName, change.oldUnicodeLabel].filter(Boolean);
  const newParts = [change.className, change.unicodeLabel].filter(Boolean);
  return {
    oldRef: oldParts.length > 0 ? oldParts.join(' · ') : null,
    newRef: newParts.length > 0 ? newParts.join(' · ') : null,
  };
}

export function getBreakingTypeLabel(type: InvalidReferenceType): string {
  switch (type) {
    case 'font_icon_deleted':
      return '字体图标删除';
    case 'font_changed_to_svg_only':
      return '改为仅 SVG';
    case 'icon_slug_changed':
      return '英文标识变更';
    case 'font_config_changed':
      return '字体配置变更';
    case 'class_reassigned':
      return 'Class 指向变化';
    default:
      return String(type);
  }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

type ReleaseTreeInput = Pick<
  ReleaseDetail,
  'zipFileName' | 'fontConfig' | 'fontFormats' | 'iconCount' | 'fontIconCount' | 'svgOnlyCount'
>;

export function buildReleaseZipTree(release: ReleaseTreeInput): string {
  const { fontConfig, fontFormats, iconCount, fontIconCount, svgOnlyCount } = release;
  const dir = fontConfig.fontDir.trim();
  const dirPrefix = dir && !dir.endsWith('/') ? `${dir}/` : dir;
  const lines = [release.zipFileName || 'release.zip'];
  if (fontIconCount > 0) {
    const formats = fontFormats.length > 0 ? fontFormats.join(',') : fontConfig.formats.join(',');
    lines.push(`├── ${dirPrefix}${fontConfig.fileName}.{${formats}}`);
    lines.push(`├── ${fontConfig.fileName}.css`);
  } else {
    lines.push('├── （全部为仅 SVG，不生成字体文件与字体 CSS）');
  }
  lines.push('├── manifest.json');
  lines.push('├── demo.html（离线图标示例与接入说明）');
  lines.push('├── THIRD_PARTY_LICENSES.txt');
  lines.push(`└── svg/（${iconCount} 个独立调整后 SVG，其中仅 SVG 图标 ${svgOnlyCount} 枚）`);
  return lines.join('\n');
}

export function getReleaseIconReferences(
  icon: ReleaseIconItem,
  fontConfig: FontConfig,
): {
  isFont: boolean;
  className: string | null;
  html: string | null;
  unicodeLabel: string | null;
  svgPath: string | null;
} {
  if (icon.mode === 'font') {
    const className = icon.className ?? `${fontConfig.prefix}${icon.slug}`;
    return {
      isFont: true,
      className,
      html: `<i class="${fontConfig.baseClass} ${className}"></i>`,
      unicodeLabel: icon.unicodeLabel ?? formatUnicode(icon.unicode),
      svgPath: null,
    };
  }
  return {
    isFont: false,
    className: null,
    html: null,
    unicodeLabel: null,
    svgPath: `svg/${icon.slug}.svg`,
  };
}

export function formatReleaseChangeSummary(
  changes: readonly ReleaseChangeItem[],
  configChanges: readonly ReleaseConfigChangeItem[],
): string[] {
  const lines: string[] = [];
  for (const category of ICON_CHANGE_CATEGORIES) {
    const count = changes.filter((item) => item.category === category).length;
    if (count > 0) {
      lines.push(`${RELEASE_CHANGE_CATEGORY_LABELS[category]} ${count} 项`);
    }
  }
  if (configChanges.length > 0) {
    lines.push(`配置变更 ${configChanges.length} 项`);
  }
  return lines;
}
