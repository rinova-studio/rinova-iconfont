import type { AdminIconifyCatalogItem, IconSourceItem } from '@rinova/shared';
import { orderCatalog, unjoinedLibraries } from './iconify-catalog';

export interface PartitionedExternalLibraries {
  syncedSources: IconSourceItem[];
  unsyncedCatalog: AdminIconifyCatalogItem[];
  totalSyncedCount: number;
  totalUnsyncedCount: number;
}

const LICENSE_HOSTS = new Set([
  'spdx.org',
  'creativecommons.org',
  'opensource.org',
  'choosealicense.com',
  'unlicense.org',
  'wtfpl.net',
  'tldrlegal.com',
]);

const SOCIAL_AND_PROFILE_HOSTS = new Set([
  'twitter.com',
  'x.com',
  'facebook.com',
  'fb.com',
  'instagram.com',
  'linkedin.com',
  'weibo.com',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'reddit.com',
  'medium.com',
  'dribbble.com',
  'behance.net',
  'pinterest.com',
  'patreon.com',
  'ko-fi.com',
  'buymeacoffee.com',
  'discord.gg',
  'discord.com',
  't.me',
  'telegram.me',
  'wikipedia.org',
  'en.wikipedia.org',
  'zh.wikipedia.org',
]);

const CODE_HOST_DOMAINS = new Set([
  'github.com',
  'gitlab.com',
  'bitbucket.org',
  'gitee.com',
  'codeberg.org',
]);

const CODE_HOST_NON_REPO_FIRST_SEGMENTS = new Set([
  'orgs',
  'users',
  'sponsors',
  'topics',
  'explore',
  'marketplace',
  'features',
  'pricing',
  'about',
  'login',
  'signup',
  'settings',
  'search',
]);

// 同名品牌官网、云平台门户或泛框架官网根路径，若未指向图标库专属页面不得作为图库官方入口
const GENERIC_BRAND_OR_PORTAL_HOSTS = new Set([
  'google.com',
  'cloud.google.com',
  'fonts.google.com',
  'about.google',
  'design.google',
  'apple.com',
  'developer.apple.com',
  'microsoft.com',
  'amazon.com',
  'aws.amazon.com',
  'ibm.com',
  'adobe.com',
  'meta.com',
  'oracle.com',
  'salesforce.com',
  'shopify.com',
  'atlassian.com',
  'bytedance.com',
  'tencent.com',
  'alibaba.com',
  'alibabagroup.com',
  'baidu.com',
  'huawei.com',
  'xiaomi.com',
  'antgroup.com',
  'alipay.com',
  'ant.design',
  'element-plus.org',
  'element.eleme.io',
  'tdesign.tencent.com',
  'arco.design',
  'semi.design',
  'getbootstrap.com',
  'tailwindcss.com',
  'vuejs.org',
  'react.dev',
  'reactjs.org',
  'angular.io',
  'angular.dev',
  'svelte.dev',
  'vercel.com',
  'netlify.com',
  'cloudflare.com',
  'stripe.com',
  'mozilla.org',
  'apache.org',
  'gnu.org',
  'w3.org',
  'docker.com',
  'kubernetes.io',
  'openai.com',
  'anthropic.com',
  'nvidia.com',
  'intel.com',
  'amd.com',
  'samsung.com',
  'sony.com',
  'spotify.com',
  'slack.com',
  'notion.so',
  'linear.app',
  'dropbox.com',
  'airbnb.com',
  'uber.com',
  'netflix.com',
  'paypal.com',
  'visa.com',
  'mastercard.com',
]);

const ICON_LIBRARY_PATH_PATTERN =
  /(?:^|[-_/])(icons?|symbols?|sf-symbols|glyphs?|emoji|illustrations?|material-design|architecture|design-system|fluent)(?:$|[-_/.])/i;

export function normalizeLibraryNeedle(text: string): string {
  return text.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

export function extractSourcePrefix(
  source: Pick<IconSourceItem, 'kind' | 'code' | 'config'>,
): string | null {
  const fromConfig = source.config?.prefix;
  if (typeof fromConfig === 'string' && fromConfig.trim().length > 0) {
    return fromConfig.trim();
  }
  if (source.kind === 'iconify' && source.code.startsWith('iconify:')) {
    const prefix = source.code.slice('iconify:'.length).trim();
    return prefix.length > 0 ? prefix : null;
  }
  return null;
}

export function matchesLibraryName(
  target: { name: string; prefix?: string | null },
  query: string,
): boolean {
  const needle = normalizeLibraryNeedle(query);
  if (!needle) {
    return true;
  }
  if (normalizeLibraryNeedle(target.name).includes(needle)) {
    return true;
  }
  if (target.prefix && normalizeLibraryNeedle(target.prefix).includes(needle)) {
    return true;
  }
  return false;
}

export function partitionExternalLibraries(
  sources: readonly IconSourceItem[],
  catalogItems: readonly AdminIconifyCatalogItem[],
  query: string,
): PartitionedExternalLibraries {
  const syncedPrefixes = new Set<string>();
  const syncedIds = new Set<string>();
  for (const source of sources) {
    syncedIds.add(source.id);
    const prefix = extractSourcePrefix(source);
    if (prefix) {
      syncedPrefixes.add(prefix.toLowerCase());
    }
  }

  const allUnsynced = orderCatalog(
    unjoinedLibraries([...catalogItems]).filter(
      (item) => !syncedPrefixes.has(item.prefix.toLowerCase()) && (!item.sourceId || !syncedIds.has(item.sourceId)),
    ),
  );

  const syncedSources = sources.filter((source) =>
    matchesLibraryName(
      {
        name: source.name,
        prefix: extractSourcePrefix(source),
      },
      query,
    ),
  );

  const unsyncedCatalog = allUnsynced.filter((item) =>
    matchesLibraryName({ name: item.name, prefix: item.prefix }, query),
  );

  return {
    syncedSources,
    unsyncedCatalog,
    totalSyncedCount: sources.length,
    totalUnsyncedCount: allUnsynced.length,
  };
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isReliableLibraryOfficialUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!host) {
    return false;
  }

  const segments = parsed.pathname
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
  const lowerSegments = segments.map((segment) => segment.toLowerCase());

  if (LICENSE_HOSTS.has(host) || SOCIAL_AND_PROFILE_HOSTS.has(host)) {
    return false;
  }

  if (
    lowerSegments.includes('licenses') ||
    lowerSegments.some((segment) => /^licen[cs]e(?:\.[a-z0-9]+)?$/.test(segment))
  ) {
    return false;
  }

  if (CODE_HOST_DOMAINS.has(host)) {
    if (segments.length < 2) {
      return false;
    }
    if (CODE_HOST_NON_REPO_FIRST_SEGMENTS.has(lowerSegments[0]!)) {
      return false;
    }
    return true;
  }

  if (host === 'figma.com') {
    if (lowerSegments[0] === 'file' || lowerSegments[0] === 'design') {
      return segments.length >= 2;
    }
    if (lowerSegments[0] === 'community' && lowerSegments[1] === 'file') {
      return segments.length >= 3;
    }
    return false;
  }

  if (host === 'npmjs.com' || host === 'npm.im') {
    return lowerSegments[0] === 'package' && segments.length >= 2;
  }

  if (GENERIC_BRAND_OR_PORTAL_HOSTS.has(host)) {
    if (segments.length === 0) {
      return false;
    }
    return ICON_LIBRARY_PATH_PATTERN.test(parsed.pathname);
  }

  return true;
}

export function resolveReliableLibraryOfficialUrl(
  source: Pick<IconSourceItem, 'kind' | 'code' | 'homepageUrl' | 'config'> | null | undefined,
  catalogByPrefix?: ReadonlyMap<string, Pick<AdminIconifyCatalogItem, 'authorUrl'>>,
): string | null {
  if (!source) {
    return null;
  }
  const candidates: Array<string | null> = [
    readNonEmptyString(source.config?.sourceUrl),
    readNonEmptyString(source.homepageUrl),
    readNonEmptyString(source.config?.authorUrl),
  ];

  if (source.kind === 'iconify' && catalogByPrefix) {
    const prefix = extractSourcePrefix(source);
    if (prefix) {
      const catalogEntry = catalogByPrefix.get(prefix.toLowerCase());
      candidates.push(readNonEmptyString(catalogEntry?.authorUrl));
    }
  }

  for (const candidate of candidates) {
    if (candidate && isReliableLibraryOfficialUrl(candidate)) {
      return candidate;
    }
  }

  return null;
}
