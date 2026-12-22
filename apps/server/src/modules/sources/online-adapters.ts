import { APP_VERSION } from '@rinova/shared';
import { collectionNames } from './iconify-preview.js';
import type {
  IconLibrarySourceKind,
  IconSourceItem,
  SourceFetchIconsResponse,
  SourceIconItem,
} from '@rinova/shared';
import { sanitizeSvg, SvgEngineError } from '@rinova/svg-engine';
import {
  SourceAdapterError,
  SOURCE_ERROR_CODES,
  withSourceTimeout,
  type AdapterFetchIconsRequest,
  type AdapterSearchRequest,
  type AdapterSearchResult,
  type IconSourceAdapter,
} from './adapter.js';
import {
  readConfigString,
  resolveCollectionName,
  resolveOriginalId,
  resolveSourcePrefix,
  resolveSourceUrl,
} from './mapping.js';

export interface OnlineAdapterDeps {
  source: IconSourceItem;
  offlineMode?: boolean;
  apiBaseUrl?: string;
  timeoutMs?: number;
}

interface IconifyIconPayload {
  body?: unknown;
  width?: unknown;
  height?: unknown;
  left?: unknown;
  top?: unknown;
  hFlip?: unknown;
  vFlip?: unknown;
  rotate?: unknown;
}

interface IconifyJsonPayload {
  prefix?: unknown;
  width?: unknown;
  height?: unknown;
  icons?: Record<string, IconifyIconPayload>;
  aliases?: Record<string, { parent?: unknown }>;
}

interface CustomIconPayload {
  key?: unknown;
  id?: unknown;
  name?: unknown;
  displayName?: unknown;
  title?: unknown;
  svg?: unknown;
  body?: unknown;
  width?: unknown;
  height?: unknown;
  viewBox?: unknown;
}

const DEFAULT_ICON_SIZE = 24;
const ICONIFY_API_BASE = 'https://api.iconify.design';

function toPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function buildSanitizedSourceIcon(
  source: IconSourceItem,
  key: string,
  payload: { body: string; width: number; height: number; viewBox?: string | null },
  metadata: { iconName?: string; displayName?: string; originalId?: string },
): SourceIconItem {
  const rawSvg = /^\s*<svg[\s>]/i.test(payload.body)
    ? payload.body
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${payload.viewBox ?? `0 0 ${payload.width} ${payload.height}`}" width="${payload.width}" height="${payload.height}">${payload.body}</svg>`;
  let sanitized: ReturnType<typeof sanitizeSvg>;
  try {
    sanitized = sanitizeSvg(rawSvg);
  } catch (error) {
    if (error instanceof SvgEngineError) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        `图标 ${key} 的 SVG 未通过安全校验：${error.message}`,
        { sourceId: source.id, details: { iconKey: key, svgCode: error.code } },
      );
    }
    throw error;
  }
  const iconName = metadata.iconName ?? key;
  return {
    sourceId: source.id,
    sourceCode: source.code,
    sourceKind: source.kind,
    sourceName: source.name,
    iconKey: key,
    iconName,
    displayName: metadata.displayName ?? iconName,
    svg: sanitized.sanitizedSvg,
    width: payload.width,
    height: payload.height,
    viewBox: sanitized.viewBox,
    author: source.author,
    license: source.license,
    licenseUrl: source.licenseUrl,
    sourceUrl: resolveSourceUrl(source),
    collectionName: resolveCollectionName(source),
    originalId: metadata.originalId ?? resolveOriginalId(source, key),
    local: false,
  };
}

async function fetchExternal(
  url: string,
  options: {
    signal: AbortSignal;
    accept: string;
    sourceId: string;
  },
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      headers: {
        Accept: options.accept,
        'User-Agent': `Rinova-Iconfont/${APP_VERSION} (icon-source-proxy)`,
      },
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof SourceAdapterError) {
      throw error;
    }
    throw new SourceAdapterError(
      SOURCE_ERROR_CODES.SOURCE_UNAVAILABLE,
      '图标源服务不可达，请稍后重试',
      { sourceId: options.sourceId, cause: error },
    );
  }
  if (!response.ok) {
    throw new SourceAdapterError(
      SOURCE_ERROR_CODES.SOURCE_UNAVAILABLE,
      `图标源返回错误状态 ${response.status}`,
      { sourceId: options.sourceId, details: { status: response.status } },
    );
  }
  return response;
}

function readIconifyJsonResponse(data: unknown, sourceId: string): IconifyJsonPayload {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new SourceAdapterError(
      SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      'Iconify 接口返回格式不正确',
      { sourceId },
    );
  }
  return data as IconifyJsonPayload;
}

function resolveIconifyIcon(
  payload: IconifyJsonPayload,
  name: string,
): { icon: IconifyIconPayload; key: string } | null {
  const icons = payload.icons ?? {};
  const aliases = payload.aliases ?? {};
  const direct = icons[name];
  if (direct) {
    return { icon: direct, key: name };
  }
  const alias = aliases[name];
  const parent = alias && typeof alias.parent === 'string' ? alias.parent : null;
  if (parent && icons[parent]) {
    return { icon: icons[parent]!, key: parent };
  }
  return null;
}

function parseIconifyResults(
  source: IconSourceItem,
  payload: IconifyJsonPayload,
  names: string[],
): SourceIconItem[] {
  const defaultWidth = toPositiveNumber(payload.width, DEFAULT_ICON_SIZE);
  const defaultHeight = toPositiveNumber(payload.height, defaultWidth);
  const results: SourceIconItem[] = [];
  for (const name of names) {
    const resolved = resolveIconifyIcon(payload, name);
    if (!resolved) {
      continue;
    }
    const body = readString(resolved.icon.body);
    if (!body) {
      continue;
    }
    const width = toPositiveNumber(resolved.icon.width, defaultWidth);
    const height = toPositiveNumber(resolved.icon.height, defaultHeight);
    try {
      results.push(
        buildSanitizedSourceIcon(
          source,
          name,
          { body, width, height },
          { iconName: name, displayName: name },
        ),
      );
    } catch {
      continue;
    }
  }
  return results;
}

const collections = new Map<string, { expires: number; names: string[] }>();

export class IconifyOnlineAdapter implements IconSourceAdapter {
  readonly sourceId: string;
  readonly kind: IconLibrarySourceKind = 'iconify';
  private readonly source: IconSourceItem;
  private readonly offlineMode: boolean;
  private readonly apiBaseUrl: string;
  private readonly timeoutMs?: number;

  constructor(deps: OnlineAdapterDeps) {
    this.source = deps.source;
    this.sourceId = deps.source.id;
    this.offlineMode = deps.offlineMode ?? false;
    this.apiBaseUrl = (deps.apiBaseUrl ?? ICONIFY_API_BASE).replace(/\/+$/, '');
    this.timeoutMs = deps.timeoutMs;
  }

  private assertUsable(): string {
    if (!this.source.enabled) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_DISABLED,
        `图标源 ${this.source.name} 已停用`,
        { sourceId: this.source.id },
      );
    }
    if (this.offlineMode) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_UNAVAILABLE,
        `图标集 ${this.source.name} 尚未同步到本地，离线模式下不可用`,
        { sourceId: this.source.id },
      );
    }
    const prefix = resolveSourcePrefix(this.source);
    if (!prefix) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_INVALID_CONFIG,
        `图标源 ${this.source.name} 缺少 Iconify 集合前缀`,
        { sourceId: this.source.id },
      );
    }
    return prefix;
  }

  async search(request: AdapterSearchRequest): Promise<AdapterSearchResult> {
    const prefix = this.assertUsable();
    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    if (!request.query.trim()) {
      const url = new URL(`${this.apiBaseUrl}/collection`);
      url.searchParams.set('prefix', prefix);
      const cached = collections.get(url.href);
      let names: string[];
      if (!cached || cached.expires <= Date.now()) {
        names = await withSourceTimeout(async signal => {
          const response = await fetchExternal(url.href, {
            signal, accept: 'application/json', sourceId: this.source.id,
          });
          const data = await response.json() as Record<string, unknown>;
          if (data?.prefix !== prefix) {
            throw new SourceAdapterError(SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE, 'Iconify 集合前缀不匹配');
          }
          return collectionNames(data);
        }, { timeoutMs, sourceId: this.source.id, signal: request.signal });
        if (collections.size >= 32) collections.delete(collections.keys().next().value!);
        collections.set(url.href, { names, expires: Date.now() + 300000 });
      } else names = cached.names;
      return this.readPage(prefix, names.slice(request.start, request.start + request.limit), names.length, request);
    }
    const searchUrl = new URL(`${this.apiBaseUrl}/search`);
    searchUrl.searchParams.set('query', request.query);
    searchUrl.searchParams.set('prefixes', prefix);
    searchUrl.searchParams.set('limit', String(request.limit));
    searchUrl.searchParams.set('start', String(request.start));

    const searchData = await withSourceTimeout(
      async (signal) => {
        const response = await fetchExternal(searchUrl.href, {
          signal,
          accept: 'application/json',
          sourceId: this.source.id,
        });
        try {
          return (await response.json()) as unknown;
        } catch (error) {
          throw new SourceAdapterError(
            SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
            'Iconify 搜索接口返回非 JSON 内容',
            { sourceId: this.source.id, cause: error },
          );
        }
      },
      { timeoutMs, sourceId: this.source.id, signal: request.signal },
    );

    if (!searchData || typeof searchData !== 'object' || Array.isArray(searchData)) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        'Iconify 搜索返回格式不正确',
        { sourceId: this.source.id },
      );
    }
    const record = searchData as { icons?: unknown; total?: unknown };
    const rawIcons = Array.isArray(record.icons)
      ? record.icons.filter((item): item is string => typeof item === 'string')
      : [];
    const names: string[] = [];
    for (const fullId of rawIcons) {
      const separator = fullId.indexOf(':');
      const iconPrefix = separator >= 0 ? fullId.slice(0, separator) : '';
      const iconName = separator >= 0 ? fullId.slice(separator + 1) : fullId;
      if (iconPrefix && iconPrefix !== prefix) {
        continue;
      }
      if (iconName && !names.includes(iconName)) {
        names.push(iconName);
      }
    }
    const total =
      typeof record.total === 'number' && Number.isFinite(record.total)
        ? record.total
        : rawIcons.length;
    return this.readPage(prefix, names.slice(0, request.limit), total, request);
  }

  private async readPage(prefix: string, names: string[], total: number, request: AdapterSearchRequest) {
    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    if (names.length === 0) {
      return { results: [], total, hasMore: false };
    }

    const iconsUrl = new URL(`${this.apiBaseUrl}/${encodeURIComponent(prefix)}.json`);
    iconsUrl.searchParams.set('icons', names.join(','));
    const iconsData = await withSourceTimeout(
      async (signal) => {
        const response = await fetchExternal(iconsUrl.href, {
          signal,
          accept: 'application/json',
          sourceId: this.source.id,
        });
        try {
          return readIconifyJsonResponse(await response.json(), this.source.id);
        } catch (error) {
          if (error instanceof SourceAdapterError) {
            throw error;
          }
          throw new SourceAdapterError(
            SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
            'Iconify 图标数据接口返回非 JSON 内容',
            { sourceId: this.source.id, cause: error },
          );
        }
      },
      { timeoutMs, sourceId: this.source.id, signal: request.signal },
    );
    const results = parseIconifyResults(this.source, iconsData, names);
    return {
      results,
      total,
      hasMore: request.start + names.length < total,
    };
  }

  async fetchIcons(request: AdapterFetchIconsRequest): Promise<SourceFetchIconsResponse> {
    const prefix = this.assertUsable();
    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    const keys = Array.from(new Set(request.iconKeys.map((key) => key.trim()).filter(Boolean)));
    if (keys.length === 0) {
      return { icons: [], failures: [] };
    }
    const iconsUrl = new URL(`${this.apiBaseUrl}/${encodeURIComponent(prefix)}.json`);
    iconsUrl.searchParams.set('icons', keys.join(','));
    const payload = await withSourceTimeout(
      async (signal) => {
        const response = await fetchExternal(iconsUrl.href, {
          signal,
          accept: 'application/json',
          sourceId: this.source.id,
        });
        try {
          return readIconifyJsonResponse(await response.json(), this.source.id);
        } catch (error) {
          if (error instanceof SourceAdapterError) {
            throw error;
          }
          throw new SourceAdapterError(
            SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
            'Iconify 图标数据接口返回非 JSON 内容',
            { sourceId: this.source.id, cause: error },
          );
        }
      },
      { timeoutMs, sourceId: this.source.id, signal: request.signal },
    );
    const icons: SourceIconItem[] = [];
    const failures: SourceFetchIconsResponse['failures'] = [];
    const defaultWidth = toPositiveNumber(payload.width, DEFAULT_ICON_SIZE);
    const defaultHeight = toPositiveNumber(payload.height, defaultWidth);
    for (const key of keys) {
      const resolved = resolveIconifyIcon(payload, key);
      const body = resolved ? readString(resolved.icon.body) : null;
      if (!resolved || !body) {
        failures.push({
          iconKey: key,
          code: SOURCE_ERROR_CODES.SOURCE_ICON_NOT_FOUND,
          message: `图标 ${key} 不存在或已下架`,
        });
        continue;
      }
      const width = toPositiveNumber(resolved.icon.width, defaultWidth);
      const height = toPositiveNumber(resolved.icon.height, defaultHeight);
      try {
        icons.push(
          buildSanitizedSourceIcon(
            this.source,
            key,
            { body, width, height },
            { iconName: key, displayName: key },
          ),
        );
      } catch (error) {
        failures.push({
          iconKey: key,
          code: error instanceof SourceAdapterError ? error.code : SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
          message: error instanceof Error ? error.message : `图标 ${key} 获取失败`,
        });
      }
    }
    return { icons, failures };
  }
}

function resolveCustomEndpoint(baseUrl: string, endpoint: string): string {
  try {
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    return new URL(endpoint, normalizedBase).href.replace(/%7Bkey%7D/gi, '{key}');
  } catch (error) {
    throw new SourceAdapterError(
      SOURCE_ERROR_CODES.SOURCE_INVALID_CONFIG,
      '自定义在线图标源端点地址无效',
      { cause: error },
    );
  }
}

export class CustomUrlAdapter implements IconSourceAdapter {
  readonly sourceId: string;
  readonly kind: IconLibrarySourceKind = 'custom_url';
  private readonly source: IconSourceItem;
  private readonly offlineMode: boolean;
  private readonly timeoutMs?: number;
  private readonly searchEndpoint: string;
  private readonly iconEndpoint: string;

  constructor(deps: OnlineAdapterDeps) {
    this.source = deps.source;
    this.sourceId = deps.source.id;
    this.offlineMode = deps.offlineMode ?? false;
    this.timeoutMs = deps.timeoutMs;
    const baseUrl = readConfigString(this.source.config, 'baseUrl');
    const searchEndpoint = readConfigString(this.source.config, 'searchEndpoint');
    const iconEndpoint = readConfigString(this.source.config, 'iconEndpoint');
    if (!baseUrl || !searchEndpoint || !iconEndpoint) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_INVALID_CONFIG,
        `自定义在线图标源 ${this.source.name} 缺少接入配置`,
        { sourceId: this.source.id },
      );
    }
    this.searchEndpoint = resolveCustomEndpoint(baseUrl, searchEndpoint);
    this.iconEndpoint = resolveCustomEndpoint(baseUrl, iconEndpoint);
  }

  private assertUsable(): void {
    if (!this.source.enabled) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_DISABLED,
        `图标源 ${this.source.name} 已停用`,
        { sourceId: this.source.id },
      );
    }
    if (this.offlineMode) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_UNAVAILABLE,
        `在线图标源 ${this.source.name} 在离线模式下不可用`,
        { sourceId: this.source.id },
      );
    }
  }

  private buildIconRequestUrl(key: string): string {
    if (this.iconEndpoint.includes('{key}')) {
      return this.iconEndpoint.replace(/\{key\}/g, encodeURIComponent(key));
    }
    const url = new URL(this.iconEndpoint);
    url.searchParams.set('key', key);
    return url.href;
  }

  private async fetchIconSvg(
    key: string,
    signal?: AbortSignal,
  ): Promise<{ body: string; width: number; height: number; viewBox?: string | null; displayName?: string; iconName?: string }> {
    const timeoutMs = this.timeoutMs;
    return withSourceTimeout(
      async (timeoutSignal) => {
        const response = await fetchExternal(this.buildIconRequestUrl(key), {
          signal: signal ?? timeoutSignal,
          accept: 'application/json, image/svg+xml, text/plain',
          sourceId: this.source.id,
        });
        const contentType = response.headers.get('content-type') ?? '';
        let body: string | null = null;
        let width = DEFAULT_ICON_SIZE;
        let height = DEFAULT_ICON_SIZE;
        let viewBox: string | null = null;
        let displayName: string | undefined;
        let iconName: string | undefined;
        if (contentType.includes('application/json')) {
          let data: unknown;
          try {
            data = await response.json();
          } catch (error) {
            throw new SourceAdapterError(
              SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
              `图标 ${key} 返回非 JSON 内容`,
              { sourceId: this.source.id, cause: error },
            );
          }
          if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new SourceAdapterError(
              SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
              `图标 ${key} 返回格式不正确`,
              { sourceId: this.source.id },
            );
          }
          const item = data as CustomIconPayload;
          body = readString(item.svg) ?? readString(item.body);
          width = toPositiveNumber(item.width, DEFAULT_ICON_SIZE);
          height = toPositiveNumber(item.height, width);
          viewBox = readString(item.viewBox);
          displayName = readString(item.displayName) ?? readString(item.title) ?? readString(item.name) ?? undefined;
          iconName = readString(item.name) ?? undefined;
        } else {
          body = (await response.text()).trim();
        }
        if (!body) {
          throw new SourceAdapterError(
            SOURCE_ERROR_CODES.SOURCE_ICON_NOT_FOUND,
            `图标 ${key} 不存在或缺少 SVG 内容`,
            { sourceId: this.source.id },
          );
        }
        return { body, width, height, viewBox, displayName, iconName };
      },
      { timeoutMs, sourceId: this.source.id, signal },
    );
  }

  async search(request: AdapterSearchRequest): Promise<AdapterSearchResult> {
    this.assertUsable();
    const searchUrl = new URL(this.searchEndpoint);
    searchUrl.searchParams.set('query', request.query);
    searchUrl.searchParams.set('limit', String(request.limit));
    searchUrl.searchParams.set('start', String(request.start));
    const timeoutMs = request.timeoutMs ?? this.timeoutMs;
    const data = await withSourceTimeout(
      async (signal) => {
        const response = await fetchExternal(searchUrl.href, {
          signal,
          accept: 'application/json',
          sourceId: this.source.id,
        });
        try {
          return (await response.json()) as unknown;
        } catch (error) {
          throw new SourceAdapterError(
            SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
            '自定义图标源搜索接口返回非 JSON 内容',
            { sourceId: this.source.id, cause: error },
          );
        }
      },
      { timeoutMs, sourceId: this.source.id, signal: request.signal },
    );
    let rawItems: unknown[] = [];
    let total = 0;
    if (Array.isArray(data)) {
      rawItems = data;
      total = data.length;
    } else if (data && typeof data === 'object') {
      const record = data as { icons?: unknown; items?: unknown; total?: unknown };
      if (Array.isArray(record.icons)) {
        rawItems = record.icons;
      } else if (Array.isArray(record.items)) {
        rawItems = record.items;
      }
      total =
        typeof record.total === 'number' && Number.isFinite(record.total)
          ? record.total
          : rawItems.length;
    } else {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        '自定义图标源搜索返回格式不正确',
        { sourceId: this.source.id },
      );
    }

    const results: SourceIconItem[] = [];
    for (const rawItem of rawItems) {
      if (results.length >= request.limit) {
        break;
      }
      if (typeof rawItem === 'string') {
        const key = rawItem.trim();
        if (!key) {
          continue;
        }
        try {
          const svg = await this.fetchIconSvg(key, request.signal);
          results.push(
            buildSanitizedSourceIcon(
              this.source,
              key,
              svg,
              { iconName: svg.iconName, displayName: svg.displayName },
            ),
          );
        } catch {
          continue;
        }
        continue;
      }
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        continue;
      }
      const item = rawItem as CustomIconPayload;
      const key = readString(item.key) ?? readString(item.id) ?? readString(item.name);
      if (!key) {
        continue;
      }
      const width = toPositiveNumber(item.width, DEFAULT_ICON_SIZE);
      const height = toPositiveNumber(item.height, width);
      let body = readString(item.svg) ?? readString(item.body);
      let viewBox = readString(item.viewBox) ?? null;
      let displayName = readString(item.displayName) ?? readString(item.title) ?? readString(item.name) ?? undefined;
      let iconName = readString(item.name) ?? undefined;
      if (!body) {
        try {
          const svg = await this.fetchIconSvg(key, request.signal);
          body = svg.body;
          viewBox = svg.viewBox ?? viewBox;
          displayName = displayName ?? svg.displayName;
          iconName = iconName ?? svg.iconName;
        } catch {
          continue;
        }
      }
      try {
        results.push(
          buildSanitizedSourceIcon(
            this.source,
            key,
            { body, width, height, viewBox },
            { iconName, displayName },
          ),
        );
      } catch {
        continue;
      }
    }
    return {
      results,
      total,
      hasMore: rawItems.length >= request.limit || (rawItems.length > 0 && request.start + rawItems.length < total),
    };
  }

  async fetchIcons(request: AdapterFetchIconsRequest): Promise<SourceFetchIconsResponse> {
    this.assertUsable();
    const keys = Array.from(new Set(request.iconKeys.map((key) => key.trim()).filter(Boolean)));
    const icons: SourceIconItem[] = [];
    const failures: SourceFetchIconsResponse['failures'] = [];
    for (const key of keys) {
      try {
        const svg = await this.fetchIconSvg(key, request.signal);
        icons.push(
          buildSanitizedSourceIcon(
            this.source,
            key,
            svg,
            { iconName: svg.iconName, displayName: svg.displayName },
          ),
        );
      } catch (error) {
        failures.push({
          iconKey: key,
          code: error instanceof SourceAdapterError ? error.code : SOURCE_ERROR_CODES.SOURCE_ICON_NOT_FOUND,
          message: error instanceof Error ? error.message : `图标 ${key} 获取失败`,
        });
      }
    }
    return { icons, failures };
  }
}

export function createOnlineAdapter(
  source: IconSourceItem,
  options: { offlineMode?: boolean; apiBaseUrl?: string; timeoutMs?: number } = {},
): IconSourceAdapter {
  if (source.kind === 'custom_url') {
    return new CustomUrlAdapter({
      source,
      offlineMode: options.offlineMode,
      timeoutMs: options.timeoutMs,
    });
  }
  return new IconifyOnlineAdapter({
    source,
    offlineMode: options.offlineMode,
    apiBaseUrl: options.apiBaseUrl,
    timeoutMs: options.timeoutMs,
  });
}
