import {
  ICONIFY_PREVIEW_PAGE_SIZE,
  SOURCE_ADMIN_ERROR_CODES as codes,
  suggestSlugFromFileName,
  type IconifyCompareResponse,
  type IconifyPreviewInput,
  type IconifyPreviewResponse,
} from '@rinova/shared';
import { sanitizeSvg } from '@rinova/svg-engine';
import { AppError } from '../../errors.js';
import { fetchExternalText } from './custom-source.js';

const concepts = [
  ['home', 'house', 'home-outlined', 'home-line', 'home-2', 'home-filled'],
  ['search', 'search-outlined', 'magnifying-glass', 'search-line', 'zoom'],
  ['user', 'user-outlined', 'person', 'account', 'user-line', 'user-round'],
  ['settings', 'setting', 'setting-outlined', 'gear', 'cog', 'settings-line', 'settings-2'],
];

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function invalid(): never {
  throw new AppError(502, codes.SOURCE_INVALID_RESPONSE, 'Iconify 预览数据格式不正确');
}

export function collectionNames(data: Record<string, unknown>) {
  const groups = record(data.categories) ? Object.values(data.categories) : [];
  if (Array.isArray(data.uncategorized)) groups.push(data.uncategorized);
  if (!groups.length && data.total !== 0) invalid();
  const names = new Set<string>();
  for (const group of groups) {
    if (Array.isArray(group)) for (const name of group) if (validName(name)) names.add(name);
  }
  return [...names].sort();
}

function sampleNames(names: string[], samples: string[]) {
  const available = new Set(names);
  const selected = new Set<string>();
  for (const alternatives of concepts) {
    const match = alternatives.find(name => available.has(name));
    if (match) selected.add(match);
  }
  for (const name of [...samples, ...names]) {
    if (selected.size >= 8) break;
    if (available.has(name)) selected.add(name);
  }
  return [...selected];
}

function normalizeQuery(input: string) {
  const query = input.trim().toLowerCase();
  return /\p{Script=Han}/u.test(query) ? suggestSlugFromFileName(query) ?? query : query.replace(/\s+/g, '-');
}

function filteredNames(names: string[], query: string) {
  if (!query) return names;
  const related = concepts.find(group => group.includes(query)) ?? [];
  return [...new Set([...related.filter(name => names.includes(name)), ...names.filter(name => name.includes(query))])];
}

function previewSvg(data: Record<string, unknown>, name: string): string | null {
  if (!record(data.icons)) return null;
  const alias = record(data.aliases) ? data.aliases[name] : null;
  const icon = data.icons[name] ?? (record(alias) && validName(alias.parent) ? data.icons[alias.parent] : null);
  if (!record(icon) || typeof icon.body !== 'string' || icon.body.length > 65536) return null;
  // 不把翻转或旋转过的别名误画为原图。
  if ([icon, alias].some(value => record(value) && (value.rotate || value.hFlip || value.vFlip))) return null;
  const width = icon.width ?? data.width ?? 16;
  const height = icon.height ?? data.height ?? 16;
  const left = icon.left ?? data.left ?? 0;
  const top = icon.top ?? data.top ?? 0;
  if (![width, height, left, top].every(Number.isFinite) || Number(width) <= 0 || Number(height) <= 0) return null;
  try {
    return sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${width} ${height}">${icon.body}</svg>`).sanitizedSvg;
  } catch {
    return null;
  }
}

interface PreviewOptions {
  config: { offlineMode: boolean };
  apiBaseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function createIconifyPreview(options: PreviewOptions) {
  const base = (options.apiBaseUrl ?? 'https://api.iconify.design').replace(/\/+$/, '');
  const pending = new Map<string, Promise<Record<string, unknown>>>();
  const cache = new Map<string, { expires: number; size: number; data: Record<string, unknown> }>();
  let size = 0;

  type Validate = (data: Record<string, unknown>) => boolean;

  async function load(path: string, validate: Validate) {
    const text = await fetchExternalText(base + path, {
      accept: 'application/json', maxBytes: 2 * 1024 * 1024,
      timeoutMs: options.timeoutMs, fetchImpl: options.fetchImpl,
    });
    let data: unknown;
    try { data = JSON.parse(text); } catch { invalid(); }
    // 仅缓存结构有效的响应，以便失败后可立即重试。
    if (!record(data) || !validate(data)) invalid();
    while (cache.size >= 96 || size + text.length > 8 * 1024 * 1024) {
      const first = cache.keys().next().value;
      if (first === undefined) break;
      size -= cache.get(first)!.size;
      cache.delete(first);
    }
    cache.set(path, { expires: Date.now() + 300_000, data, size: text.length });
    size += text.length;
    return data;
  }

  async function read(path: string, validate: Validate) {
    if (options.config.offlineMode) {
      throw new AppError(503, codes.SOURCE_OFFLINE_UNAVAILABLE, '离线模式下无法预览在线图库');
    }
    const entry = cache.get(path);
    if (entry && entry.expires > Date.now()) return entry.data;
    if (entry) {
      size -= entry.size;
      cache.delete(path);
    }
    const active = pending.get(path);
    if (active) return active;
    if (pending.size >= 8) throw new AppError(429, codes.SOURCE_UNAVAILABLE, '预览请求较多，请稍后重试');
    const request = load(path, validate).finally(() => pending.delete(path));
    pending.set(path, request);
    return request;
  }

  return {
    async compareIconify(queryText: string): Promise<IconifyCompareResponse> {
      const query = normalizeQuery(queryText);
      const data = await read(`/search?query=${encodeURIComponent(query)}&limit=999`, value => Array.isArray(value.icons));
      if (!Array.isArray(data.icons)) invalid();
      const groups = new Map<string, Set<string>>();
      for (const id of data.icons.slice(0, 999)) {
        if (typeof id !== 'string') continue;
        const [prefix, name, extra] = id.split(':');
        if (!validName(prefix) || prefix.length > 80 || !validName(name) || extra !== undefined) continue;
        const names = groups.get(prefix) ?? new Set<string>();
        if (names.size < 4) names.add(name);
        groups.set(prefix, names);
      }
      return {
        query,
        limited: data.icons.length >= 999 || (typeof data.total === 'number' && data.total > data.icons.length),
        groups: [...groups].map(([prefix, names]) => ({ prefix, names: [...names] })),
      };
    },

    async previewIconify(input: IconifyPreviewInput): Promise<IconifyPreviewResponse> {
      const { prefix } = input;
      const query = input.mode === 'browse' ? normalizeQuery(input.query) : '';
      let names: string[];
      let total: number;
      if (input.mode === 'matches') {
        names = [...new Set(input.names)];
        total = names.length;
      } else {
        const collection = await read(`/collection?prefix=${encodeURIComponent(prefix)}`, value =>
          value.prefix === prefix && (Array.isArray(value.uncategorized) || record(value.categories) || value.total === 0),
        );
        const all = filteredNames(collectionNames(collection), query);
        total = all.length;
        if (input.mode === 'samples') names = sampleNames(all, input.samples);
        else {
          const start = (input.page - 1) * ICONIFY_PREVIEW_PAGE_SIZE;
          names = all.slice(start, start + ICONIFY_PREVIEW_PAGE_SIZE);
        }
      }
      if (!names.length) return { query, total, icons: [] };
      const data = await read(`/${prefix}.json?icons=${names.join(',')}`, value =>
        value.prefix === prefix && record(value.icons),
      );
      let icons = names.map(name => ({ name, svg: previewSvg(data, name) }));
      if (input.mode === 'samples') icons = icons.filter(icon => icon.svg).slice(0, 4);
      return { query, total, icons };
    },
  };
}
