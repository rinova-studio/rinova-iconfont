import { z } from 'zod';
import type { IconMode, IconSourceMeta, IconTransform } from './icons.js';
import type { FontConfig, FontFormat } from './projects.js';

export type FontConfigSnapshot = FontConfig;

export const FONT_CONFIG_FIELDS = [
  'fontName',
  'baseClass',
  'prefix',
  'fontDir',
  'fileName',
  'formats',
] as const;

export type FontConfigField = (typeof FONT_CONFIG_FIELDS)[number];

export const FONT_CONFIG_FIELD_LABELS: Record<FontConfigField, string> = {
  fontName: '字体名',
  baseClass: '基础 Class',
  prefix: '图标前缀',
  fontDir: '字体目录',
  fileName: '字体文件名',
  formats: '输出格式',
};

export const RELEASE_CHANGE_CATEGORIES = [
  'added',
  'replaced',
  'transformed',
  'renamed',
  'metadata_updated',
  'mode_changed',
  'deleted',
  'config_changed',
] as const;

export type ReleaseIconChangeCategory = Exclude<
  (typeof RELEASE_CHANGE_CATEGORIES)[number],
  'config_changed'
>;

export type ReleaseChangeCategory = (typeof RELEASE_CHANGE_CATEGORIES)[number];

export const ICON_CHANGE_CATEGORIES: readonly ReleaseIconChangeCategory[] = [
  'added',
  'replaced',
  'transformed',
  'renamed',
  'metadata_updated',
  'mode_changed',
  'deleted',
];

export const RELEASE_CHANGE_CATEGORY_LABELS: Record<ReleaseChangeCategory, string> = {
  added: '新增',
  replaced: '替换',
  transformed: '图形调整',
  renamed: '英文标识变更',
  metadata_updated: '属性修改',
  mode_changed: '用途变化',
  deleted: '删除',
  config_changed: '配置变更',
};

export type ReleaseMetadataField = 'display_name' | 'keywords' | 'group';

export interface ReleaseIconSnapshot {
  releaseIconId?: string | null;
  draftIconId: string;
  slug: string;
  displayName: string;
  keywords: string[];
  groupId?: string | null;
  groupName: string | null;
  mode: IconMode;
  unicode: number | null;
  isMulticolor: boolean;
  originalSvg: string;
  monochromeSvg: string | null;
  transform: IconTransform;
  sourceMeta: IconSourceMeta;
  graphicHash?: string | null;
  lastModifiedByName: string | null;
  lastModifiedAt: number;
}

export interface DraftIconSnapshot {
  id: string;
  slug: string;
  displayName: string;
  keywords: string[];
  groupId: string | null;
  groupName: string | null;
  mode: IconMode;
  unicode: number | null;
  isMulticolor: boolean;
  originalSvg: string;
  monochromeSvg: string | null;
  graphicHash: string;
  transform: IconTransform;
  sourceMeta: IconSourceMeta;
  updatedByName: string | null;
  updatedAt: number;
}

export interface ProjectDraftDeletionRecord {
  id?: string;
  releaseIconId: string;
  slug: string;
  displayName: string;
  unicode: number | null;
  mode: IconMode;
  lastSvg: string;
  deletedBy?: string | null;
  deletedByName: string;
  deletedAt: number;
}

export interface ProjectSnapshotInput {
  baseReleaseId?: string | null;
  baseIcons: ReleaseIconSnapshot[];
  draftIcons: DraftIconSnapshot[];
  baseFontConfig: FontConfigSnapshot | null;
  draftFontConfig: FontConfigSnapshot;
  draftDeletions?: ProjectDraftDeletionRecord[];
  draftFontConfigUpdatedByName?: string | null;
  draftFontConfigUpdatedAt?: number | null;
}

export interface ReleaseChangeItem {
  category: ReleaseIconChangeCategory;
  iconId: string | null;
  draftIconId: string | null;
  releaseIconId: string | null;
  slug: string;
  oldSlug: string | null;
  displayName: string;
  oldDisplayName: string | null;
  mode: IconMode | null;
  oldMode: IconMode | null;
  unicode: number | null;
  oldUnicode: number | null;
  unicodeLabel: string | null;
  oldUnicodeLabel: string | null;
  className: string | null;
  oldClassName: string | null;
  beforeSvg: string | null;
  afterSvg: string | null;
  oldKeywords?: string[];
  newKeywords?: string[];
  oldGroupName?: string | null;
  newGroupName?: string | null;
  metadataFields?: ReleaseMetadataField[];
  oldTransform?: IconTransform;
  newTransform?: IconTransform;
  modifiedByName: string | null;
  modifiedAt: number | null;
}

export interface ReleaseConfigChangeItem {
  category: 'config_changed';
  field: FontConfigField;
  label: string;
  oldValue: string | FontFormat[] | null;
  newValue: string | FontFormat[];
  modifiedByName: string | null;
  modifiedAt: number | null;
}

export type InvalidReferenceType =
  | 'font_icon_deleted'
  | 'font_changed_to_svg_only'
  | 'icon_slug_changed'
  | 'font_config_changed'
  | 'class_reassigned';

export interface InvalidReferenceItem {
  type: InvalidReferenceType;
  iconId: string | null;
  slug: string | null;
  displayName: string | null;
  oldDisplayName?: string | null;
  oldClassName: string | null;
  oldUnicode: number | null;
  oldUnicodeLabel: string | null;
  newSlug?: string | null;
  newClassName?: string | null;
  newUnicode?: number | null;
  newUnicodeLabel?: string | null;
  reason: string;
  suggestion: string;
  newReference: string | null;
  oldGraphicSvg?: string | null;
  newGraphicSvg?: string | null;
  oldBaseClass?: string | null;
  newBaseClass?: string | null;
  oldPrefix?: string | null;
  newPrefix?: string | null;
  oldClassRule?: string | null;
  newClassRule?: string | null;
  oldReferenceExample?: string | null;
  newReferenceExample?: string | null;
  oldClassInvalid: boolean;
  oldUnicodeInvalid: boolean;
}

export interface ReleaseIconStats {
  baseIconCount: number;
  draftIconCount: number;
  draftFontCount: number;
  draftSvgOnlyCount: number;
}

export interface ReleaseDiffResult {
  isFirstRelease: boolean;
  changes: ReleaseChangeItem[];
  configChanges: ReleaseConfigChangeItem[];
  breakingChanges: InvalidReferenceItem[];
  counts: Record<ReleaseChangeCategory, number>;
  hasChanges: boolean;
  hasBreakingChanges: boolean;
  iconStats: ReleaseIconStats;
}

export function formatUnicodeLabel(unicode: number | null | undefined): string | null {
  if (unicode === null || unicode === undefined) {
    return null;
  }
  return `U+${unicode.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function iconClassName(
  fontConfig: Pick<FontConfig, 'prefix'>,
  slug: string,
): string {
  return `${fontConfig.prefix}${slug}`;
}

export function iconHtmlReference(
  fontConfig: Pick<FontConfig, 'baseClass' | 'prefix'>,
  slug: string,
): string {
  return `<i class="${fontConfig.baseClass} ${fontConfig.prefix}${slug}"></i>`;
}

function stringArraysEqual(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function normalizeTransform(transform: IconTransform): IconTransform {
  return {
    scale: transform.scale ?? 100,
    offsetX: transform.offsetX ?? 0,
    offsetY: transform.offsetY ?? 0,
    rotate: transform.rotate ?? 0,
    flipH: transform.flipH ?? false,
    flipV: transform.flipV ?? false,
  };
}

function transformsEqual(left: IconTransform, right: IconTransform): boolean {
  const a = normalizeTransform(left);
  const b = normalizeTransform(right);
  return (
    a.scale === b.scale &&
    a.offsetX === b.offsetX &&
    a.offsetY === b.offsetY &&
    a.rotate === b.rotate &&
    a.flipH === b.flipH &&
    a.flipV === b.flipV
  );
}

function isGraphicChanged(base: ReleaseIconSnapshot, draft: DraftIconSnapshot): boolean {
  if (base.graphicHash && draft.graphicHash) {
    return base.graphicHash !== draft.graphicHash;
  }
  return base.originalSvg !== draft.originalSvg;
}

function isGroupChanged(base: ReleaseIconSnapshot, draft: DraftIconSnapshot): boolean {
  if (base.groupId !== undefined) {
    return (base.groupId ?? null) !== (draft.groupId ?? null);
  }
  return (base.groupName ?? null) !== (draft.groupName ?? null);
}

function findDraftDeletion(
  base: ReleaseIconSnapshot,
  byReleaseIconId: Map<string, ProjectDraftDeletionRecord>,
  bySlug: Map<string, ProjectDraftDeletionRecord>,
): ProjectDraftDeletionRecord | null {
  if (base.releaseIconId) {
    const direct = byReleaseIconId.get(base.releaseIconId);
    if (direct) {
      return direct;
    }
  }
  return bySlug.get(base.slug) ?? null;
}

function buildDraftChangeItem(
  category: ReleaseIconChangeCategory,
  draft: DraftIconSnapshot,
  base: ReleaseIconSnapshot | null,
  draftConfig: FontConfigSnapshot,
  baseConfig: FontConfigSnapshot,
): ReleaseChangeItem {
  return {
    category,
    iconId: draft.id,
    draftIconId: draft.id,
    releaseIconId: base?.releaseIconId ?? null,
    slug: draft.slug,
    oldSlug: base ? base.slug : null,
    displayName: draft.displayName,
    oldDisplayName: base ? base.displayName : null,
    mode: draft.mode,
    oldMode: base ? base.mode : null,
    unicode: draft.unicode,
    oldUnicode: base ? base.unicode : null,
    unicodeLabel: formatUnicodeLabel(draft.unicode),
    oldUnicodeLabel: formatUnicodeLabel(base?.unicode ?? null),
    className: draft.mode === 'font' ? iconClassName(draftConfig, draft.slug) : null,
    oldClassName:
      base && base.mode === 'font' ? iconClassName(baseConfig, base.slug) : null,
    beforeSvg: base?.originalSvg ?? null,
    afterSvg: draft.originalSvg,
    modifiedByName: draft.updatedByName ?? null,
    modifiedAt: draft.updatedAt,
  };
}

function buildDeletedChangeItem(
  base: ReleaseIconSnapshot,
  deletion: ProjectDraftDeletionRecord | null,
  baseConfig: FontConfigSnapshot,
): ReleaseChangeItem {
  const slug = deletion?.slug ?? base.slug;
  const displayName = deletion?.displayName ?? base.displayName;
  const unicode = deletion ? deletion.unicode : base.unicode;
  const mode = deletion?.mode ?? base.mode;
  return {
    category: 'deleted',
    iconId: base.draftIconId,
    draftIconId: base.draftIconId,
    releaseIconId: base.releaseIconId ?? deletion?.releaseIconId ?? null,
    slug,
    oldSlug: slug,
    displayName,
    oldDisplayName: displayName,
    mode: null,
    oldMode: mode,
    unicode: null,
    oldUnicode: unicode,
    unicodeLabel: null,
    oldUnicodeLabel: formatUnicodeLabel(unicode),
    className: null,
    oldClassName: mode === 'font' ? iconClassName(baseConfig, slug) : null,
    beforeSvg: base.originalSvg,
    afterSvg: null,
    modifiedByName: deletion?.deletedByName ?? null,
    modifiedAt: deletion?.deletedAt ?? null,
  };
}

export function computeReleaseDiff(input: ProjectSnapshotInput): ReleaseDiffResult {
  const baseConfig = input.baseFontConfig ?? input.draftFontConfig;
  const draftConfig = input.draftFontConfig;
  const baseIcons = input.baseIcons;
  const draftIcons = input.draftIcons;

  const baseById = new Map<string, ReleaseIconSnapshot>();
  for (const base of baseIcons) {
    baseById.set(base.draftIconId, base);
  }
  const draftById = new Map<string, DraftIconSnapshot>();
  const draftBySlug = new Map<string, DraftIconSnapshot>();
  for (const draft of draftIcons) {
    draftById.set(draft.id, draft);
    draftBySlug.set(draft.slug, draft);
  }

  const deletionByReleaseIconId = new Map<string, ProjectDraftDeletionRecord>();
  const deletionBySlug = new Map<string, ProjectDraftDeletionRecord>();
  for (const deletion of input.draftDeletions ?? []) {
    deletionByReleaseIconId.set(deletion.releaseIconId, deletion);
    if (!deletionBySlug.has(deletion.slug)) {
      deletionBySlug.set(deletion.slug, deletion);
    }
  }

  const added: ReleaseChangeItem[] = [];
  const replaced: ReleaseChangeItem[] = [];
  const transformed: ReleaseChangeItem[] = [];
  const renamed: ReleaseChangeItem[] = [];
  const metadataUpdated: ReleaseChangeItem[] = [];
  const modeChanged: ReleaseChangeItem[] = [];
  const deleted: ReleaseChangeItem[] = [];

  for (const draft of draftIcons) {
    const base = baseById.get(draft.id) ?? null;
    if (!base) {
      added.push(buildDraftChangeItem('added', draft, null, draftConfig, baseConfig));
      continue;
    }
    if (isGraphicChanged(base, draft)) {
      replaced.push({
        ...buildDraftChangeItem('replaced', draft, base, draftConfig, baseConfig),
        oldTransform: normalizeTransform(base.transform),
        newTransform: normalizeTransform(draft.transform),
      });
    } else if (!transformsEqual(base.transform, draft.transform)) {
      transformed.push({
        ...buildDraftChangeItem('transformed', draft, base, draftConfig, baseConfig),
        oldTransform: normalizeTransform(base.transform),
        newTransform: normalizeTransform(draft.transform),
      });
    }
    if (base.slug !== draft.slug) {
      renamed.push(buildDraftChangeItem('renamed', draft, base, draftConfig, baseConfig));
    }
    if (base.mode !== draft.mode) {
      modeChanged.push(
        buildDraftChangeItem('mode_changed', draft, base, draftConfig, baseConfig),
      );
    }
    const metadataFields: ReleaseMetadataField[] = [];
    if ((base.displayName ?? '') !== (draft.displayName ?? '')) {
      metadataFields.push('display_name');
    }
    if (!stringArraysEqual(base.keywords ?? [], draft.keywords ?? [])) {
      metadataFields.push('keywords');
    }
    if (isGroupChanged(base, draft)) {
      metadataFields.push('group');
    }
    if (metadataFields.length > 0) {
      metadataUpdated.push({
        ...buildDraftChangeItem(
          'metadata_updated',
          draft,
          base,
          draftConfig,
          baseConfig,
        ),
        metadataFields,
        oldKeywords: [...(base.keywords ?? [])],
        newKeywords: [...(draft.keywords ?? [])],
        oldGroupName: base.groupName ?? null,
        newGroupName: draft.groupName ?? null,
      });
    }
  }

  for (const base of baseIcons) {
    if (draftById.has(base.draftIconId)) {
      continue;
    }
    const deletion = findDraftDeletion(base, deletionByReleaseIconId, deletionBySlug);
    deleted.push(buildDeletedChangeItem(base, deletion, baseConfig));
  }

  const configChanges: ReleaseConfigChangeItem[] = [];
  if (input.baseFontConfig !== null && input.baseFontConfig !== undefined) {
    const previousConfig = input.baseFontConfig;
    for (const field of FONT_CONFIG_FIELDS) {
      const oldValue = previousConfig[field];
      const newValue = draftConfig[field];
      const changed =
        field === 'formats'
          ? !stringArraysEqual(
              oldValue as readonly string[],
              newValue as readonly string[],
            )
          : oldValue !== newValue;
      if (changed) {
        configChanges.push({
          category: 'config_changed',
          field,
          label: FONT_CONFIG_FIELD_LABELS[field],
          oldValue: Array.isArray(oldValue) ? [...oldValue] : oldValue,
          newValue: Array.isArray(newValue) ? [...newValue] : newValue,
          modifiedByName: input.draftFontConfigUpdatedByName ?? null,
          modifiedAt: input.draftFontConfigUpdatedAt ?? null,
        });
      }
    }
  }

  const breakingChanges = computeBreakingChanges({
    baseIcons,
    draftIcons,
    draftById,
    draftBySlug,
    baseConfig,
    draftConfig,
    baseFontConfig: input.baseFontConfig,
    deletionByReleaseIconId,
    deletionBySlug,
  });

  const changes = [
    ...added,
    ...replaced,
    ...transformed,
    ...renamed,
    ...metadataUpdated,
    ...modeChanged,
    ...deleted,
  ];

  const counts: Record<ReleaseChangeCategory, number> = {
    added: added.length,
    replaced: replaced.length,
    transformed: transformed.length,
    renamed: renamed.length,
    metadata_updated: metadataUpdated.length,
    mode_changed: modeChanged.length,
    deleted: deleted.length,
    config_changed: configChanges.length,
  };

  const draftFontCount = draftIcons.filter((icon) => icon.mode === 'font').length;
  const isFirstRelease =
    !input.baseReleaseId && baseIcons.length === 0 && input.baseFontConfig === null;

  return {
    isFirstRelease,
    changes,
    configChanges,
    breakingChanges,
    counts,
    hasChanges: changes.length > 0 || configChanges.length > 0,
    hasBreakingChanges: breakingChanges.length > 0,
    iconStats: {
      baseIconCount: baseIcons.length,
      draftIconCount: draftIcons.length,
      draftFontCount,
      draftSvgOnlyCount: draftIcons.length - draftFontCount,
    },
  };
}

interface BreakingChangeContext {
  baseIcons: ReleaseIconSnapshot[];
  draftIcons: DraftIconSnapshot[];
  draftById: Map<string, DraftIconSnapshot>;
  draftBySlug: Map<string, DraftIconSnapshot>;
  baseConfig: FontConfigSnapshot;
  draftConfig: FontConfigSnapshot;
  baseFontConfig: FontConfigSnapshot | null;
  deletionByReleaseIconId: Map<string, ProjectDraftDeletionRecord>;
  deletionBySlug: Map<string, ProjectDraftDeletionRecord>;
}

function computeBreakingChanges(context: BreakingChangeContext): InvalidReferenceItem[] {
  const {
    baseIcons,
    draftIcons,
    draftById,
    draftBySlug,
    baseConfig,
    draftConfig,
    deletionByReleaseIconId,
    deletionBySlug,
  } = context;
  const breaking: InvalidReferenceItem[] = [];

  for (const base of baseIcons) {
    if (draftById.has(base.draftIconId) || base.mode !== 'font') {
      continue;
    }
    const deletion = findDraftDeletion(base, deletionByReleaseIconId, deletionBySlug);
    const slug = deletion?.slug ?? base.slug;
    const displayName = deletion?.displayName ?? base.displayName;
    const unicode = deletion ? deletion.unicode : base.unicode;
    const oldClass = iconClassName(baseConfig, slug);
    const unicodeLabel = formatUnicodeLabel(unicode);
    breaking.push({
      type: 'font_icon_deleted',
      iconId: base.draftIconId,
      slug,
      displayName,
      oldClassName: oldClass,
      oldUnicode: unicode,
      oldUnicodeLabel: unicodeLabel,
      newSlug: null,
      newClassName: null,
      newUnicode: null,
      newUnicodeLabel: null,
      reason: `字体图标「${slug}」已删除，原 Class「${oldClass}」与 Unicode 不再提供字体图形（已分配的编码继续保留）`,
      suggestion: `请移除对「${oldClass}」${unicodeLabel ? ` 与 ${unicodeLabel}` : ''} 的引用；原编码永久保留，不会分配给其他图标`,
      newReference: null,
      oldGraphicSvg: base.originalSvg,
      newGraphicSvg: null,
      oldClassInvalid: true,
      oldUnicodeInvalid: true,
    });
  }

  for (const base of baseIcons) {
    const draft = draftById.get(base.draftIconId);
    if (!draft || base.mode !== 'font' || draft.mode !== 'svg-only') {
      continue;
    }
    const oldClass = iconClassName(baseConfig, base.slug);
    const oldUnicodeLabel = formatUnicodeLabel(base.unicode);
    const svgReference = `svg/${draft.slug}.svg`;
    breaking.push({
      type: 'font_changed_to_svg_only',
      iconId: draft.id,
      slug: base.slug,
      displayName: draft.displayName,
      oldClassName: oldClass,
      oldUnicode: base.unicode,
      oldUnicodeLabel,
      newSlug: draft.slug,
      newClassName: null,
      newUnicode: null,
      newUnicodeLabel: null,
      reason: `字体图标「${base.slug}」已改为仅 SVG，原 Class「${oldClass}」与 Unicode 不再提供字体图形（已分配的编码继续保留）`,
      suggestion: `字体引用已失效，请改为独立 SVG 引用「${svgReference}」`,
      newReference: svgReference,
      oldGraphicSvg: base.originalSvg,
      newGraphicSvg: draft.originalSvg,
      oldClassInvalid: true,
      oldUnicodeInvalid: true,
    });
  }

  for (const base of baseIcons) {
    const draft = draftById.get(base.draftIconId);
    if (
      !draft ||
      base.mode !== 'font' ||
      draft.mode !== 'font' ||
      base.slug === draft.slug
    ) {
      continue;
    }
    const oldClass = iconClassName(baseConfig, base.slug);
    const newClass = iconClassName(draftConfig, draft.slug);
    const unicodeLabel = formatUnicodeLabel(draft.unicode);
    breaking.push({
      type: 'icon_slug_changed',
      iconId: draft.id,
      slug: base.slug,
      displayName: draft.displayName,
      oldDisplayName: base.displayName,
      oldClassName: oldClass,
      oldUnicode: base.unicode,
      oldUnicodeLabel: formatUnicodeLabel(base.unicode),
      newSlug: draft.slug,
      newClassName: newClass,
      newUnicode: draft.unicode,
      newUnicodeLabel: unicodeLabel,
      reason: `字体图标英文标识由「${base.slug}」改为「${draft.slug}」，原 Class「${oldClass}」失效${unicodeLabel ? `；Unicode ${unicodeLabel} 仍有效，不列为失效` : ''}`,
      suggestion: `请将「${oldClass}」替换为「${newClass}」，Unicode 引用保持不变`,
      newReference: iconHtmlReference(draftConfig, draft.slug),
      oldGraphicSvg: base.originalSvg,
      newGraphicSvg: draft.originalSvg,
      oldClassInvalid: true,
      oldUnicodeInvalid: false,
    });
  }

  const baseClassChanged =
    context.baseFontConfig !== null &&
    context.baseFontConfig !== undefined &&
    context.baseFontConfig.baseClass !== draftConfig.baseClass;
  const prefixChanged =
    context.baseFontConfig !== null &&
    context.baseFontConfig !== undefined &&
    context.baseFontConfig.prefix !== draftConfig.prefix;
  const sampleFontDraft = draftIcons.find((icon) => icon.mode === 'font');
  if ((baseClassChanged || prefixChanged) && sampleFontDraft) {
    const parts: string[] = [];
    if (baseClassChanged) {
      parts.push(`基础 Class 由「${baseConfig.baseClass}」改为「${draftConfig.baseClass}」`);
    }
    if (prefixChanged) {
      parts.push(`图标前缀由「${baseConfig.prefix}」改为「${draftConfig.prefix}」`);
    }
    const oldClassRule = `<i class="${baseConfig.baseClass} ${baseConfig.prefix}<slug>"></i>`;
    const newClassRule = `<i class="${draftConfig.baseClass} ${draftConfig.prefix}<slug>"></i>`;
    const oldExample = iconHtmlReference(baseConfig, sampleFontDraft.slug);
    const newExample = iconHtmlReference(draftConfig, sampleFontDraft.slug);
    breaking.push({
      type: 'font_config_changed',
      iconId: null,
      slug: null,
      displayName: null,
      oldClassName: null,
      oldUnicode: null,
      oldUnicodeLabel: null,
      newClassName: null,
      reason: `${parts.join('，')}，项目字体图标的所有 Class 引用规则发生变化`,
      suggestion: `请按新引用规则「${newClassRule}」更新所有字体图标引用（例如「${oldExample}」改为「${newExample}」）；Unicode 引用不受影响`,
      newReference: newExample,
      oldBaseClass: baseConfig.baseClass,
      newBaseClass: draftConfig.baseClass,
      oldPrefix: baseConfig.prefix,
      newPrefix: draftConfig.prefix,
      oldClassRule,
      newClassRule,
      oldReferenceExample: oldExample,
      newReferenceExample: newExample,
      oldClassInvalid: true,
      oldUnicodeInvalid: false,
    });
  }

  for (const base of baseIcons) {
    if (base.mode !== 'font') {
      continue;
    }
    const owner = draftBySlug.get(base.slug);
    if (!owner || owner.id === base.draftIconId || owner.mode !== 'font') {
      continue;
    }
    const sameDraft = draftById.get(base.draftIconId);
    const oldClass = iconClassName(baseConfig, base.slug);
    const newClass = iconClassName(draftConfig, base.slug);
    const oldUnicodeInvalid = !(sameDraft && sameDraft.mode === 'font');
    const fateNote = sameDraft
      ? sameDraft.mode === 'font'
        ? `原图标已改名为「${sameDraft.slug}」，原编码 ${formatUnicodeLabel(sameDraft.unicode) ?? ''} 仍有效`
        : '原图标已改为仅 SVG，原编码不再提供字体图形'
      : '原图标已删除，原编码不再提供字体图形（编码继续保留）';
    const newUnicodeLabel = formatUnicodeLabel(owner.unicode);
    breaking.push({
      type: 'class_reassigned',
      iconId: owner.id,
      slug: base.slug,
      displayName: owner.displayName,
      oldDisplayName: base.displayName,
      oldClassName: oldClass,
      oldUnicode: base.unicode,
      oldUnicodeLabel: formatUnicodeLabel(base.unicode),
      newSlug: owner.slug,
      newClassName: newClass,
      newUnicode: owner.unicode,
      newUnicodeLabel,
      reason: `Class「${oldClass}」（原指「${base.displayName || base.slug}」）现指向另一枚图标「${owner.displayName || owner.slug}」；${fateNote}`,
      suggestion: `请核对引用：若需原图标请改用其现有 Class 或 Unicode；若需新图标可使用「${newClass}」${newUnicodeLabel ? ` 或 ${newUnicodeLabel}` : ''}`,
      newReference: iconHtmlReference(draftConfig, owner.slug),
      oldGraphicSvg: base.originalSvg,
      newGraphicSvg: owner.originalSvg,
      oldClassInvalid: false,
      oldUnicodeInvalid,
    });
  }

  return breaking;
}

export const RELEASE_VERSION_CONFLICT_CODE = 'VERSION_ALREADY_EXISTS' as const;

export const releaseVersionSchema = z
  .string()
  .trim()
  .min(1, '请填写版本号')
  .max(64, '版本号不能超过 64 个字符')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    '版本号只能包含字母、数字、点、下划线和连字符，且需以字母或数字开头',
  );

export type ReleaseVersionErrorCode = 'VALIDATION_ERROR' | typeof RELEASE_VERSION_CONFLICT_CODE;

export interface ReleaseVersionValidation {
  ok: boolean;
  version: string;
  conflict: boolean;
  errorCode: ReleaseVersionErrorCode | null;
  message: string | null;
}

export function validateReleaseVersion(
  input: string,
  existingVersions: readonly string[] = [],
): ReleaseVersionValidation {
  const parsed = releaseVersionSchema.safeParse(input);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? '版本号格式不合法';
    return {
      ok: false,
      version: typeof input === 'string' ? input.trim() : '',
      conflict: false,
      errorCode: 'VALIDATION_ERROR',
      message,
    };
  }
  const version = parsed.data;
  if (existingVersions.includes(version)) {
    return {
      ok: false,
      version,
      conflict: true,
      errorCode: RELEASE_VERSION_CONFLICT_CODE,
      message: `版本号「${version}」已被本项目使用，请修改后重试`,
    };
  }
  return {
    ok: true,
    version,
    conflict: false,
    errorCode: null,
    message: null,
  };
}

export type RecommendedVersionSource = 'first_release' | 'incremented' | 'fallback';

export interface RecommendVersionInput {
  releaseCount: number;
  lastVersion?: string | null;
  lastSeqNo?: number | null;
  existingVersions?: readonly string[];
}

export interface RecommendedVersion {
  version: string;
  source: RecommendedVersionSource;
  nextSeqNo: number;
  conflict: boolean;
  errorCode: ReleaseVersionErrorCode | null;
  message: string | null;
}

export function recommendNextVersion(input: RecommendVersionInput): RecommendedVersion {
  if (!Number.isInteger(input.releaseCount) || input.releaseCount < 0) {
    throw new RangeError('releaseCount 必须为非负整数');
  }
  const lastSeqNo = input.lastSeqNo ?? input.releaseCount;
  if (!Number.isInteger(lastSeqNo) || lastSeqNo < 0) {
    throw new RangeError('lastSeqNo 必须为非负整数');
  }
  const existingVersions = input.existingVersions ?? [];
  const nextSeqNo = lastSeqNo + 1;

  let candidate: string;
  let source: RecommendedVersionSource;
  if (input.releaseCount === 0) {
    candidate = 'v1';
    source = 'first_release';
  } else {
    const lastVersion = (input.lastVersion ?? '').trim();
    const match = /^(.*?)(\d+)$/.exec(lastVersion);
    if (match) {
      const prefix = match[1] ?? '';
      const digits = match[2] ?? '0';
      candidate = `${prefix}${(BigInt(digits) + 1n).toString()}`;
      source = 'incremented';
    } else {
      candidate = `v${nextSeqNo}`;
      source = 'fallback';
    }
  }

  const validation = validateReleaseVersion(candidate, existingVersions);
  return {
    version: candidate,
    source,
    nextSeqNo,
    conflict: validation.conflict,
    errorCode: validation.errorCode,
    message: validation.message,
  };
}
