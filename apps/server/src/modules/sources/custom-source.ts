import { APP_VERSION, createUlid, type IconSourceItem } from '@rinova/shared';
import { sanitizeSvg, SvgEngineError } from '@rinova/svg-engine';
import { strFromU8, unzipSync } from 'fflate';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { sourceIcons } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import {
  SOURCE_ERROR_CODES,
  SourceAdapterError,
  withSourceTimeout,
} from './adapter.js';
import { createSourceRecord } from './repository.js';

export const SOURCE_ADMIN_ERROR_CODES = {
  ...SOURCE_ERROR_CODES,
  SOURCE_OFFLINE_UNAVAILABLE: 'SOURCE_OFFLINE_UNAVAILABLE',
  SOURCE_UPLOAD_TOO_LARGE: 'SOURCE_UPLOAD_TOO_LARGE',
  SOURCE_ARCHIVE_UNSAFE: 'SOURCE_ARCHIVE_UNSAFE',
  SOURCE_ARCHIVE_INVALID: 'SOURCE_ARCHIVE_INVALID',
  SOURCE_ICON_INVALID: 'SOURCE_ICON_INVALID',
} as const;

const DEFAULT_SOURCE_TIMEOUT_MS = 5000;
const EXTERNAL_USER_AGENT = `Rinova-Iconfont/${APP_VERSION} (icon-source-admin)`;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_SAMPLE_SEARCH_BYTES = 1024 * 1024;
const MAX_SAMPLE_ICON_BYTES = 2 * 1024 * 1024;
const MAX_SOURCE_ICONS = 20_000;
const DEFAULT_ICON_SIZE = 24;
const ZIP_MANIFEST_FILENAME = 'manifest.json';

export interface CustomZipLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
  maxManifestBytes: number;
}

export const DEFAULT_CUSTOM_ZIP_LIMITS: CustomZipLimits = {
  maxEntries: 5000,
  maxEntryBytes: 16 * 1024 * 1024,
  maxTotalBytes: 128 * 1024 * 1024,
  maxManifestBytes: 1024 * 1024,
};

export interface SourceValidationIssue {
  field?: string;
  file?: string;
  iconKey?: string;
  message: string;
}

interface ExtractedMetadata {
  name: string | null;
  author: string | null;
  license: string | null;
  licenseUrl: string | null;
  homepageUrl: string | null;
  missingFields: string[];
  issues: SourceValidationIssue[];
}

interface CompleteMetadata {
  name: string;
  author: string;
  license: string;
  licenseUrl: string | null;
  homepageUrl: string | null;
}

export interface PreparedSourceIcon {
  iconKey: string;
  displayName: string;
  tagsText: string;
  category: string | null;
  svgBody: string;
  width: number;
  height: number;
  viewBox: string;
}

export interface PreparedLocalSource {
  kind: 'local_json' | 'local_zip';
  name: string;
  author: string;
  license: string;
  licenseUrl: string | null;
  homepageUrl: string | null;
  config: Record<string, unknown>;
  icons: PreparedSourceIcon[];
}

export interface NormalizedCustomUrlManifest extends CompleteMetadata {
  searchEndpoint: string;
  iconEndpoint: string;
  sampleQuery: string | null;
  sampleIcon: string | null;
}

export interface CustomUrlSourceDeps {
  orm: OrmDatabase;
  sqlite: SqliteDatabase;
  offlineMode: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: number;
}

export interface LocalJsonCreateOptions {
  maxUploadBytes?: number;
  now?: number;
}

export interface LocalZipParseOptions {
  limits?: Partial<CustomZipLimits>;
  maxUploadBytes?: number;
}

export interface LocalZipCreateOptions extends LocalZipParseOptions {
  now?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readPositiveNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  return null;
}

function normalizeTags(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => readTrimmedString(item))
      .filter((item): item is string => item !== null)
      .join(' ');
  }
  return readTrimmedString(value) ?? '';
}

function tryHttpUrl(raw: unknown): string | null {
  const value = readTrimmedString(raw);
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    if (url.username || url.password) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function validateExplicitOptionalUrl(
  raw: unknown,
  field: string,
  issues: SourceValidationIssue[],
): string | null {
  const value = readTrimmedString(raw);
  if (!value) {
    return null;
  }
  const normalized = tryHttpUrl(value);
  if (!normalized) {
    issues.push({ field, message: `${field} 必须为有效的 http 或 https 地址` });
    return null;
  }
  return normalized;
}

function extractAuthor(raw: unknown): { name: string | null; url: string | null } {
  if (typeof raw === 'string') {
    return { name: readTrimmedString(raw), url: null };
  }
  if (isRecord(raw)) {
    return {
      name: readTrimmedString(raw.name) ?? readTrimmedString(raw.title),
      url: readTrimmedString(raw.url),
    };
  }
  return { name: null, url: null };
}

function extractLicense(raw: unknown): { name: string | null; url: string | null } {
  if (typeof raw === 'string') {
    return { name: readTrimmedString(raw), url: null };
  }
  if (isRecord(raw)) {
    return {
      name:
        readTrimmedString(raw.spdx) ??
        readTrimmedString(raw.title) ??
        readTrimmedString(raw.name),
      url: readTrimmedString(raw.url),
    };
  }
  return { name: null, url: null };
}

function extractMetadata(raw: {
  name?: unknown;
  author?: unknown;
  license?: unknown;
  licenseUrl?: unknown;
  homepageUrl?: unknown;
}): ExtractedMetadata {
  const missingFields: string[] = [];
  const issues: SourceValidationIssue[] = [];
  const name = readTrimmedString(raw.name);
  if (!name) {
    missingFields.push('name');
  }
  const authorInfo = extractAuthor(raw.author);
  if (!authorInfo.name) {
    missingFields.push('author');
  }
  const licenseInfo = extractLicense(raw.license);
  if (!licenseInfo.name) {
    missingFields.push('license');
  }
  const explicitLicenseUrl = validateExplicitOptionalUrl(
    raw.licenseUrl,
    'licenseUrl',
    issues,
  );
  const explicitHomepageUrl = validateExplicitOptionalUrl(
    raw.homepageUrl,
    'homepageUrl',
    issues,
  );
  return {
    name,
    author: authorInfo.name,
    license: licenseInfo.name,
    licenseUrl: explicitLicenseUrl ?? tryHttpUrl(licenseInfo.url),
    homepageUrl: explicitHomepageUrl ?? tryHttpUrl(authorInfo.url),
    missingFields,
    issues,
  };
}

function throwMetadataError(
  prefix: string,
  missingFields: string[],
  issues: SourceValidationIssue[],
): never {
  const parts: string[] = [];
  if (missingFields.length > 0) {
    parts.push(`缺少必要字段：${missingFields.join('、')}`);
  }
  if (issues.length > 0) {
    parts.push(issues.map((issue) => issue.message).join('；'));
  }
  throw new AppError(
    400,
    SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_METADATA,
    parts.length > 0 ? `${prefix}：${parts.join('；')}` : prefix,
    {
      missingFields,
      ...(issues.length > 0 ? { issues } : {}),
    },
  );
}

export function isAdminActor(actor: { role?: unknown } | null | undefined): boolean {
  return Boolean(actor && actor.role === 'admin');
}

function mapExternalFetchError(error: unknown, url: string): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof SourceAdapterError) {
    if (error.code === SOURCE_ADMIN_ERROR_CODES.SOURCE_TIMEOUT) {
      return new AppError(
        504,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_TIMEOUT,
        '请求图标源超时，请稍后重试',
        { url },
      );
    }
    return new AppError(
      502,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_UNAVAILABLE,
      `无法连接图标源：${url}`,
      { url, reason: error.message },
    );
  }
  return new AppError(
    502,
    SOURCE_ADMIN_ERROR_CODES.SOURCE_UNAVAILABLE,
    `无法连接图标源：${url}`,
    { url },
  );
}

interface ExternalFetchOptions {
  accept: string;
  maxBytes: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface ExternalFetchTextResult {
  text: string;
  contentType: string;
  url: string;
}

export async function fetchExternalResource(
  url: string,
  options: ExternalFetchOptions,
): Promise<ExternalFetchTextResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_SOURCE_TIMEOUT_MS;
  type FetchOutcome =
    | { kind: 'ok'; text: string; contentType: string }
    | { kind: 'http_error'; status: number }
    | { kind: 'too_large' };
  let outcome: FetchOutcome;
  try {
    outcome = await withSourceTimeout<FetchOutcome>(
      async (signal) => {
        const response = await fetchImpl(url, {
          method: 'GET',
          credentials: 'omit',
          headers: {
            Accept: options.accept,
            'User-Agent': EXTERNAL_USER_AGENT,
          },
          signal,
        });
        if (!response.ok) {
          return { kind: 'http_error', status: response.status };
        }
        const contentLengthHeader = response.headers.get('content-length');
        if (contentLengthHeader) {
          const contentLength = Number(contentLengthHeader);
          if (Number.isFinite(contentLength) && contentLength > options.maxBytes) {
            return { kind: 'too_large' };
          }
        }
        const text = await response.text();
        if (text.length > options.maxBytes) {
          return { kind: 'too_large' };
        }
        return {
          kind: 'ok',
          text,
          contentType: response.headers.get('content-type') ?? '',
        };
      },
      { timeoutMs, signal: options.signal },
    );
  } catch (error) {
    throw mapExternalFetchError(error, url);
  }
  if (outcome.kind === 'http_error') {
    throw new AppError(
      502,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_UNAVAILABLE,
      `请求图标源失败（HTTP ${outcome.status}）：${url}`,
      { url, status: outcome.status },
    );
  }
  if (outcome.kind === 'too_large') {
    throw new AppError(
      502,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      '图标源响应内容超过大小限制',
      { url, maxBytes: options.maxBytes },
    );
  }
  return {
    text: outcome.text,
    contentType: outcome.contentType,
    url,
  };
}

export async function fetchExternalText(
  url: string,
  options: ExternalFetchOptions,
): Promise<string> {
  const result = await fetchExternalResource(url, options);
  return result.text;
}

export function normalizeBaseUrl(rawBaseUrl: string): string {
  const trimmed = typeof rawBaseUrl === 'string' ? rawBaseUrl.trim() : '';
  if (!trimmed) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      '请填写图标库地址',
      { field: 'baseUrl' },
    );
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      '图标库地址不是有效的 URL',
      { field: 'baseUrl', reason: 'invalid_url' },
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      '图标库地址必须使用 http 或 https 协议',
      { field: 'baseUrl' },
    );
  }
  if (url.username || url.password) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      '图标库地址不能包含账号或密码信息',
      { field: 'baseUrl' },
    );
  }
  const pathname = url.pathname.replace(/\/+$/g, '');
  return `${url.origin}${pathname === '/' ? '' : pathname}`;
}

function resolveEndpointUrl(baseUrl: string, endpoint: string): string | null {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  try {
    const url = new URL(endpoint, normalizedBase);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    if (url.username || url.password) {
      return null;
    }
    return url.href.replace(/%7Bkey%7D/gi, '{key}');
  } catch {
    return null;
  }
}

function escapeXmlAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function isFullSvgMarkup(raw: string): boolean {
  const withoutBom = raw.replace(/^\uFEFF/, '');
  const withoutDeclaration = withoutBom.replace(/^\s*<\?xml[^>]*\?>\s*/i, '');
  return /^<svg[\s>]/i.test(withoutDeclaration.trimStart());
}

function wrapSvgMarkup(
  content: string,
  options: { width?: number | null; height?: number | null; viewBox?: string | null },
): string {
  const trimmed = content.trim();
  if (isFullSvgMarkup(trimmed)) {
    return trimmed;
  }
  const width = readPositiveNumber(options.width) ?? DEFAULT_ICON_SIZE;
  const height = readPositiveNumber(options.height) ?? width;
  const viewBox = readTrimmedString(options.viewBox) ?? `0 0 ${width} ${height}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escapeXmlAttribute(viewBox)}" width="${width}" height="${height}">${trimmed}</svg>`;
}

interface SanitizedIconGeometry {
  svgBody: string;
  width: number;
  height: number;
  viewBox: string;
}

function sanitizeIconSvg(
  rawSvg: string,
  context: { iconKey: string; file?: string },
): SanitizedIconGeometry {
  let sanitized: ReturnType<typeof sanitizeSvg>;
  try {
    sanitized = sanitizeSvg(rawSvg);
  } catch (error) {
    if (error instanceof SvgEngineError) {
      const location = context.file
        ? `图标文件 ${context.file}`
        : `图标 ${context.iconKey}`;
      throw new AppError(
        400,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_ICON_INVALID,
        `${location} 的 SVG 未通过安全校验：${error.message}`,
        {
          iconKey: context.iconKey,
          ...(context.file ? { file: context.file } : {}),
          svgCode: error.code,
          reason: error.message,
          stage: 'sanitize',
        },
      );
    }
    throw error;
  }
  return {
    svgBody: sanitized.sanitizedSvg,
    width: Math.max(1, Math.round(sanitized.width)),
    height: Math.max(1, Math.round(sanitized.height)),
    viewBox: sanitized.viewBox,
  };
}

function parseCustomUrlManifest(
  raw: Record<string, unknown>,
  baseUrl: string,
): NormalizedCustomUrlManifest {
  const meta = extractMetadata({
    name: raw.name,
    author: raw.author,
    license: raw.license,
    licenseUrl: raw.licenseUrl,
    homepageUrl: raw.homepageUrl,
  });
  const missingFields = [...meta.missingFields];
  const issues = [...meta.issues];
  const searchEndpointRaw = readTrimmedString(raw.searchEndpoint);
  if (!searchEndpointRaw) {
    missingFields.push('searchEndpoint');
  }
  const iconEndpointRaw = readTrimmedString(raw.iconEndpoint);
  if (!iconEndpointRaw) {
    missingFields.push('iconEndpoint');
  }
  let searchEndpoint: string | null = null;
  if (searchEndpointRaw) {
    searchEndpoint = resolveEndpointUrl(baseUrl, searchEndpointRaw);
    if (!searchEndpoint) {
      issues.push({
        field: 'searchEndpoint',
        message: 'searchEndpoint 必须解析为有效的 http 或 https 地址',
      });
    }
  }
  let iconEndpoint: string | null = null;
  if (iconEndpointRaw) {
    iconEndpoint = resolveEndpointUrl(baseUrl, iconEndpointRaw);
    if (!iconEndpoint) {
      issues.push({
        field: 'iconEndpoint',
        message: 'iconEndpoint 必须解析为有效的 http 或 https 地址',
      });
    }
  }
  if (missingFields.length > 0 || issues.length > 0 || !searchEndpoint || !iconEndpoint) {
    throwMetadataError('自定义图标源 manifest.json 校验失败', missingFields, issues);
  }
  const complete = meta as CompleteMetadata;
  return {
    ...complete,
    searchEndpoint,
    iconEndpoint,
    sampleQuery: readTrimmedString(raw.sampleQuery),
    sampleIcon: readTrimmedString(raw.sampleIcon),
  };
}

function extractSearchCandidateKeys(data: unknown, url: string): string[] {
  let rawItems: unknown[];
  if (Array.isArray(data)) {
    rawItems = data;
  } else if (isRecord(data)) {
    if (Array.isArray(data.icons)) {
      rawItems = data.icons;
    } else if (Array.isArray(data.items)) {
      rawItems = data.items;
    } else {
      throw new AppError(
        502,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        '自定义图标源搜索接口返回格式不正确，需包含 icons 或 items 数组',
        { url, stage: 'search' },
      );
    }
  } else {
    throw new AppError(
      502,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      '自定义图标源搜索接口返回格式不正确',
      { url, stage: 'search' },
    );
  }
  const keys: string[] = [];
  for (const item of rawItems) {
    if (typeof item === 'string') {
      const key = item.trim();
      if (key && !keys.includes(key)) {
        keys.push(key);
      }
      continue;
    }
    if (isRecord(item)) {
      const key =
        readTrimmedString(item.key) ??
        readTrimmedString(item.id) ??
        readTrimmedString(item.name);
      if (key && !keys.includes(key)) {
        keys.push(key);
      }
    }
  }
  return keys;
}

function buildIconEndpointUrl(iconEndpoint: string, key: string): string {
  if (iconEndpoint.includes('{key}')) {
    return iconEndpoint.replace(/\{key\}/g, encodeURIComponent(key));
  }
  const url = new URL(iconEndpoint);
  url.searchParams.set('key', key);
  return url.href;
}

interface SampleIconPayload {
  svg: string;
  width: number | null;
  height: number | null;
  viewBox: string | null;
}

function parseSampleIconPayload(
  payloadText: string,
  contentType: string,
  key: string,
  url: string,
): SampleIconPayload {
  const trimmed = payloadText.trim();
  if (!trimmed) {
    throw new AppError(
      502,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      `样例图标 ${key} 的图标接口返回空内容`,
      { url, iconKey: key, stage: 'icon' },
    );
  }
  const looksLikeJson =
    contentType.toLowerCase().includes('application/json') || trimmed.startsWith('{');
  if (looksLikeJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new AppError(
        502,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        `样例图标 ${key} 的图标接口返回非 JSON 内容`,
        { url, iconKey: key, stage: 'icon' },
      );
    }
    if (!isRecord(parsed)) {
      throw new AppError(
        502,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        `样例图标 ${key} 的图标接口返回格式不正确`,
        { url, iconKey: key, stage: 'icon' },
      );
    }
    const svgText = readTrimmedString(parsed.svg) ?? readTrimmedString(parsed.body);
    if (!svgText) {
      throw new AppError(
        502,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
        `样例图标 ${key} 的图标接口响应缺少 svg 字段`,
        { url, iconKey: key, stage: 'icon' },
      );
    }
    return {
      svg: svgText,
      width: readPositiveNumber(parsed.width),
      height: readPositiveNumber(parsed.height),
      viewBox: readTrimmedString(parsed.viewBox),
    };
  }
  return { svg: trimmed, width: null, height: null, viewBox: null };
}

export async function createCustomUrlSource(
  deps: CustomUrlSourceDeps,
  rawBaseUrl: string,
): Promise<IconSourceItem> {
  if (deps.offlineMode) {
    throw new AppError(
      503,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_OFFLINE_UNAVAILABLE,
      '离线模式下禁止访问外网，无法校验或添加自定义在线图标源',
      { stage: 'manifest' },
    );
  }
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  const manifestUrl = `${baseUrl}/manifest.json`;
  const manifestText = await fetchExternalText(manifestUrl, {
    accept: 'application/json',
    maxBytes: MAX_MANIFEST_BYTES,
    timeoutMs: deps.timeoutMs,
    fetchImpl: deps.fetchImpl,
  });
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(manifestText);
  } catch {
    throw new AppError(
      502,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      '自定义图标源 manifest.json 不是有效的 JSON',
      { url: manifestUrl, stage: 'manifest' },
    );
  }
  if (!isRecord(manifestRaw)) {
    throw new AppError(
      502,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      '自定义图标源 manifest.json 格式不正确，应为 JSON 对象',
      { url: manifestUrl, stage: 'manifest' },
    );
  }
  const manifest = parseCustomUrlManifest(manifestRaw, baseUrl);

  const sampleQuery = manifest.sampleQuery ?? 'search';
  const searchUrl = new URL(manifest.searchEndpoint);
  searchUrl.searchParams.set('query', sampleQuery);
  searchUrl.searchParams.set('limit', '1');
  searchUrl.searchParams.set('start', '0');
  const searchText = await fetchExternalText(searchUrl.href, {
    accept: 'application/json',
    maxBytes: MAX_SAMPLE_SEARCH_BYTES,
    timeoutMs: deps.timeoutMs,
    fetchImpl: deps.fetchImpl,
  });
  let searchData: unknown;
  try {
    searchData = JSON.parse(searchText);
  } catch {
    throw new AppError(
      502,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_RESPONSE,
      '自定义图标源搜索接口返回非 JSON 内容',
      { url: searchUrl.href, stage: 'search' },
    );
  }
  const candidateKeys = extractSearchCandidateKeys(searchData, searchUrl.href);
  const sampleKey = candidateKeys[0] ?? manifest.sampleIcon;
  if (!sampleKey) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_ICON_NOT_FOUND,
      '自定义图标源搜索接口未返回样例图标，且 manifest.json 未提供 sampleIcon，无法完成样例校验',
      { url: searchUrl.href, stage: 'search', missingFields: ['sampleIcon'] },
    );
  }

  const iconUrl = buildIconEndpointUrl(manifest.iconEndpoint, sampleKey);
  const iconResource = await fetchExternalResource(iconUrl, {
    accept: 'application/json, image/svg+xml, text/plain',
    maxBytes: MAX_SAMPLE_ICON_BYTES,
    timeoutMs: deps.timeoutMs,
    fetchImpl: deps.fetchImpl,
  });
  const samplePayload = parseSampleIconPayload(
    iconResource.text,
    iconResource.contentType,
    sampleKey,
    iconUrl,
  );
  const sampleSvg = wrapSvgMarkup(samplePayload.svg, {
    width: samplePayload.width,
    height: samplePayload.height,
    viewBox: samplePayload.viewBox,
  });
  sanitizeIconSvg(sampleSvg, { iconKey: sampleKey });

  const now = deps.now ?? Date.now();
  return createSourceRecord(deps.orm, {
    kind: 'custom_url',
    code: `custom-url:${createUlid(now)}`,
    name: manifest.name,
    author: manifest.author,
    license: manifest.license,
    licenseUrl: manifest.licenseUrl,
    homepageUrl: manifest.homepageUrl,
    config: {
      baseUrl,
      searchEndpoint: manifest.searchEndpoint,
      iconEndpoint: manifest.iconEndpoint,
    },
    enabled: true,
    isDefaultScope: false,
    localSynced: false,
    activeSnapshotVer: 0,
    iconCount: 0,
    now,
  });
}

function parseIconifyJsonSource(data: Record<string, unknown>): PreparedLocalSource {
  const info = isRecord(data.info) ? data.info : {};
  const meta = extractMetadata({
    name: info.name ?? data.name,
    author: info.author ?? data.author,
    license: info.license ?? data.license,
    licenseUrl: info.licenseUrl ?? data.licenseUrl,
    homepageUrl: info.homepageUrl ?? info.homepage ?? data.homepageUrl,
  });
  const missingFields = [...meta.missingFields];
  const issues = [...meta.issues];
  const prefix = readTrimmedString(data.prefix);
  if (!prefix) {
    missingFields.push('prefix');
  }
  const rawIcons = data.icons;
  if (!isRecord(rawIcons)) {
    missingFields.push('icons');
  } else if (Object.keys(rawIcons).length === 0) {
    missingFields.push('icons');
    issues.push({ field: 'icons', message: 'icons 未包含任何图标' });
  }
  if (missingFields.length > 0 || issues.length > 0) {
    throwMetadataError('Iconify JSON 图标库校验失败', missingFields, issues);
  }
  const complete = meta as CompleteMetadata;
  const iconsMap = rawIcons as Record<string, unknown>;
  const aliasesMap = isRecord(data.aliases) ? data.aliases : {};
  const topWidth = readPositiveNumber(data.width) ?? DEFAULT_ICON_SIZE;
  const topHeight = readPositiveNumber(data.height) ?? topWidth;
  const topViewBox = readTrimmedString(data.viewBox);

  interface IconDims {
    width: number;
    height: number;
    viewBox: string | null;
  }

  function computeDims(raw: Record<string, unknown>, fallback?: IconDims): IconDims {
    const explicitWidth = readPositiveNumber(raw.width);
    const explicitHeight = readPositiveNumber(raw.height);
    const width = explicitWidth ?? fallback?.width ?? topWidth;
    const height =
      explicitHeight ??
      fallback?.height ??
      (explicitWidth !== null ? width : topHeight);
    const viewBox = readTrimmedString(raw.viewBox) ?? fallback?.viewBox ?? topViewBox;
    return { width, height, viewBox };
  }

  const directEntries = new Map<string, { body: string; raw: Record<string, unknown> }>();
  const structuralIssues: SourceValidationIssue[] = [];
  for (const [rawKey, value] of Object.entries(iconsMap)) {
    const key = rawKey.trim();
    if (!key) {
      structuralIssues.push({ field: `icons.${rawKey}`, message: '图标标识不能为空' });
      continue;
    }
    if (!isRecord(value)) {
      structuralIssues.push({
        field: `icons.${rawKey}`,
        message: `图标 ${rawKey} 数据格式不正确`,
      });
      continue;
    }
    const body = readTrimmedString(value.body) ?? readTrimmedString(value.svg);
    if (!body) {
      structuralIssues.push({
        field: `icons.${rawKey}.body`,
        iconKey: key,
        message: `图标 ${rawKey} 缺少 body 数据`,
      });
      continue;
    }
    if (directEntries.has(key)) {
      structuralIssues.push({
        field: `icons.${rawKey}`,
        iconKey: key,
        message: `图标标识 ${key} 重复`,
      });
      continue;
    }
    directEntries.set(key, { body, raw: value });
  }
  if (structuralIssues.length > 0) {
    throwMetadataError(
      'Iconify JSON 图标库校验失败',
      structuralIssues.map((issue) => issue.field ?? 'icons'),
      structuralIssues,
    );
  }

  interface PendingIcon {
    key: string;
    displayName: string;
    content: string;
    dims: IconDims;
    tagsText: string;
    category: string | null;
  }
  const pending: PendingIcon[] = [];
  for (const [key, entry] of directEntries.entries()) {
    pending.push({
      key,
      displayName: readTrimmedString(entry.raw.displayName) ?? key,
      content: entry.body,
      dims: computeDims(entry.raw),
      tagsText: normalizeTags(entry.raw.tags),
      category: readTrimmedString(entry.raw.category),
    });
  }

  if (data.aliases !== undefined && !isRecord(data.aliases)) {
    throwMetadataError(
      'Iconify JSON 图标库校验失败',
      ['aliases'],
      [{ field: 'aliases', message: 'aliases 必须为对象' }],
    );
  }

  function resolveAlias(
    name: string,
    seen: Set<string>,
  ): { body: string; dims: IconDims } | null {
    const direct = directEntries.get(name);
    if (direct) {
      return { body: direct.body, dims: computeDims(direct.raw) };
    }
    const alias = aliasesMap[name];
    if (!isRecord(alias)) {
      return null;
    }
    const parent = readTrimmedString(alias.parent);
    if (!parent || seen.has(name)) {
      return null;
    }
    seen.add(name);
    const resolvedParent = resolveAlias(parent, seen);
    if (!resolvedParent) {
      return null;
    }
    return { body: resolvedParent.body, dims: computeDims(alias, resolvedParent.dims) };
  }

  const aliasIssues: SourceValidationIssue[] = [];
  for (const [rawAliasName, rawAlias] of Object.entries(aliasesMap)) {
    const aliasName = rawAliasName.trim();
    if (!aliasName) {
      aliasIssues.push({ field: `aliases.${rawAliasName}`, message: '别名不能为空' });
      continue;
    }
    if (directEntries.has(aliasName)) {
      continue;
    }
    if (!isRecord(rawAlias)) {
      aliasIssues.push({
        field: `aliases.${rawAliasName}`,
        message: `别名 ${rawAliasName} 数据格式不正确`,
      });
      continue;
    }
    const resolved = resolveAlias(aliasName, new Set<string>());
    if (!resolved) {
      aliasIssues.push({
        field: `aliases.${rawAliasName}`,
        message: `别名 ${rawAliasName} 未能指向有效的父图标`,
      });
      continue;
    }
    pending.push({
      key: aliasName,
      displayName: readTrimmedString(rawAlias.displayName) ?? aliasName,
      content: resolved.body,
      dims: resolved.dims,
      tagsText: normalizeTags(rawAlias.tags),
      category: readTrimmedString(rawAlias.category),
    });
  }
  if (aliasIssues.length > 0) {
    throwMetadataError(
      'Iconify JSON 图标库校验失败',
      aliasIssues.map((issue) => issue.field ?? 'aliases'),
      aliasIssues,
    );
  }
  if (pending.length > MAX_SOURCE_ICONS) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      `图标数量超过上限（${MAX_SOURCE_ICONS}）`,
      { iconCount: pending.length, maxIcons: MAX_SOURCE_ICONS },
    );
  }
  const icons: PreparedSourceIcon[] = pending.map((entry) => {
    const rawSvg = wrapSvgMarkup(entry.content, entry.dims);
    return {
      iconKey: entry.key,
      displayName: entry.displayName,
      tagsText: entry.tagsText,
      category: entry.category,
      ...sanitizeIconSvg(rawSvg, { iconKey: entry.key }),
    };
  });
  return {
    kind: 'local_json',
    name: complete.name,
    author: complete.author,
    license: complete.license,
    licenseUrl: complete.licenseUrl,
    homepageUrl: complete.homepageUrl,
    config: { format: 'iconify-json', prefix: prefix as string },
    icons,
  };
}

function parseRinovaJsonSource(data: Record<string, unknown>): PreparedLocalSource {
  const meta = extractMetadata({
    name: data.name,
    author: data.author,
    license: data.license,
    licenseUrl: data.licenseUrl,
    homepageUrl: data.homepageUrl,
  });
  const missingFields = [...meta.missingFields];
  const issues = [...meta.issues];
  const rawIcons = data.icons;
  if (!Array.isArray(rawIcons)) {
    missingFields.push('icons');
    issues.push({ field: 'icons', message: 'icons 必须为非空的图标数组' });
  } else if (rawIcons.length === 0) {
    missingFields.push('icons');
    issues.push({ field: 'icons', message: 'icons 未包含任何图标' });
  }
  if (missingFields.length > 0 || issues.length > 0) {
    throwMetadataError('本地 JSON 图标库校验失败', missingFields, issues);
  }
  const complete = meta as CompleteMetadata;
  const iconList = rawIcons as unknown[];
  if (iconList.length > MAX_SOURCE_ICONS) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      `图标数量超过上限（${MAX_SOURCE_ICONS}）`,
      { iconCount: iconList.length, maxIcons: MAX_SOURCE_ICONS },
    );
  }

  interface RawIconEntry {
    key: string;
    displayName: string;
    content: string;
    width: number | null;
    height: number | null;
    viewBox: string | null;
    tagsText: string;
    category: string | null;
  }
  const iconIssues: SourceValidationIssue[] = [];
  const seenKeys = new Set<string>();
  const entries: RawIconEntry[] = [];
  iconList.forEach((item, index) => {
    const label = `图标 #${index + 1}`;
    if (!isRecord(item)) {
      iconIssues.push({
        field: `icons[${index}]`,
        message: `${label} 必须为对象`,
      });
      return;
    }
    const key = readTrimmedString(item.key);
    if (!key) {
      iconIssues.push({
        field: `icons[${index}].key`,
        message: `${label} 缺少 key`,
      });
      return;
    }
    if (seenKeys.has(key)) {
      iconIssues.push({
        field: `icons[${index}].key`,
        iconKey: key,
        message: `图标标识 ${key} 重复`,
      });
      return;
    }
    seenKeys.add(key);
    const content = readTrimmedString(item.svg) ?? readTrimmedString(item.body);
    if (!content) {
      iconIssues.push({
        field: `icons[${index}].body`,
        iconKey: key,
        message: `图标 ${key} 缺少 body 或 svg 内容`,
      });
      return;
    }
    entries.push({
      key,
      displayName:
        readTrimmedString(item.displayName) ?? readTrimmedString(item.name) ?? key,
      content,
      width: readPositiveNumber(item.width),
      height: readPositiveNumber(item.height),
      viewBox: readTrimmedString(item.viewBox),
      tagsText: normalizeTags(item.tags),
      category: readTrimmedString(item.category),
    });
  });
  if (iconIssues.length > 0) {
    throwMetadataError(
      '本地 JSON 图标库校验失败',
      iconIssues.map((issue) => issue.field ?? 'icons'),
      iconIssues,
    );
  }
  const icons: PreparedSourceIcon[] = entries.map((entry) => {
    const rawSvg = wrapSvgMarkup(entry.content, {
      width: entry.width,
      height: entry.height,
      viewBox: entry.viewBox,
    });
    return {
      iconKey: entry.key,
      displayName: entry.displayName,
      tagsText: entry.tagsText,
      category: entry.category,
      ...sanitizeIconSvg(rawSvg, { iconKey: entry.key }),
    };
  });
  return {
    kind: 'local_json',
    name: complete.name,
    author: complete.author,
    license: complete.license,
    licenseUrl: complete.licenseUrl,
    homepageUrl: complete.homepageUrl,
    config: { format: 'rinova-json' },
    icons,
  };
}

export function parseLocalJsonSource(bytes: Uint8Array | Buffer): PreparedLocalSource {
  const buffer = toUint8Array(bytes);
  if (buffer.byteLength === 0) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      '上传的 JSON 文件为空',
      { reason: 'empty_file' },
    );
  }
  let text: string;
  try {
    text = strFromU8(buffer).replace(/^\uFEFF/, '');
  } catch {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      '上传的 JSON 文件不是有效的 UTF-8 文本',
      { reason: 'invalid_encoding' },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      '上传的文件不是有效的 JSON，请检查文件格式',
      { reason: error instanceof Error ? error.message : 'JSON 解析失败', stage: 'parse' },
    );
  }
  if (!isRecord(parsed)) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      'JSON 文件顶层必须为对象',
      { reason: 'invalid_root_type', stage: 'parse' },
    );
  }
  if (Array.isArray(parsed.icons)) {
    return parseRinovaJsonSource(parsed);
  }
  if (isRecord(parsed.icons)) {
    return parseIconifyJsonSource(parsed);
  }
  if (typeof parsed.prefix === 'string' && parsed.info !== undefined) {
    return parseIconifyJsonSource(parsed);
  }
  return parseRinovaJsonSource(parsed);
}

function normalizeZipEntryName(rawName: string): string | null {
  if (!rawName || rawName.includes('\0')) {
    return null;
  }
  const normalized = rawName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    return null;
  }
  const isDirectory = normalized.endsWith('/');
  const trimmed = isDirectory ? normalized.slice(0, -1) : normalized;
  if (!trimmed) {
    return null;
  }
  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') {
      return null;
    }
  }
  return isDirectory ? `${trimmed}/` : trimmed;
}

interface ZipEntryInfo {
  rawName: string;
  normalizedName: string;
  originalSize: number;
}

function unsafeArchive(message: string, details?: unknown): AppError {
  return new AppError(
    400,
    SOURCE_ADMIN_ERROR_CODES.SOURCE_ARCHIVE_UNSAFE,
    message,
    details,
  );
}

function invalidArchive(message: string, details?: unknown): AppError {
  return new AppError(
    400,
    SOURCE_ADMIN_ERROR_CODES.SOURCE_ARCHIVE_INVALID,
    message,
    details,
  );
}

function inspectZipEntries(
  bytes: Uint8Array,
  limits: CustomZipLimits,
): Map<string, ZipEntryInfo> {
  const infos = new Map<string, ZipEntryInfo>();
  let violation: AppError | null = null;
  let entryCount = 0;
  let totalOriginalSize = 0;
  try {
    unzipSync(bytes, {
      filter: (file) => {
        entryCount += 1;
        if (entryCount > limits.maxEntries) {
          violation ??= unsafeArchive(
            `压缩包条目数量超过上限（${limits.maxEntries}）`,
            { maxEntries: limits.maxEntries },
          );
          return false;
        }
        const normalized = normalizeZipEntryName(file.name);
        if (!normalized) {
          violation ??= unsafeArchive(`压缩包包含不安全的文件路径：${file.name}`, {
            entry: file.name,
          });
          return false;
        }
        if (normalized.endsWith('/')) {
          return false;
        }
        if (infos.has(normalized)) {
          violation ??= unsafeArchive(`压缩包包含重复条目：${normalized}`, {
            entry: normalized,
          });
          return false;
        }
        const originalSize =
          typeof file.originalSize === 'number' && file.originalSize >= 0
            ? file.originalSize
            : 0;
        if (originalSize > limits.maxEntryBytes) {
          violation ??= unsafeArchive(
            `压缩包内单个文件体积超过上限（${limits.maxEntryBytes} 字节）：${normalized}`,
            { entry: normalized, maxEntryBytes: limits.maxEntryBytes },
          );
          return false;
        }
        totalOriginalSize += originalSize;
        if (totalOriginalSize > limits.maxTotalBytes) {
          violation ??= unsafeArchive(
            `压缩包解压后总体积超过上限（${limits.maxTotalBytes} 字节）`,
            { maxTotalBytes: limits.maxTotalBytes },
          );
          return false;
        }
        if (
          normalized === ZIP_MANIFEST_FILENAME &&
          originalSize > limits.maxManifestBytes
        ) {
          violation ??= unsafeArchive(
            `manifest.json 体积超过上限（${limits.maxManifestBytes} 字节）`,
            { entry: normalized, maxManifestBytes: limits.maxManifestBytes },
          );
          return false;
        }
        infos.set(normalized, {
          rawName: file.name,
          normalizedName: normalized,
          originalSize,
        });
        return false;
      },
    });
  } catch {
    if (violation) {
      throw violation;
    }
    throw invalidArchive('文件损坏或不是有效的 ZIP 压缩包');
  }
  if (violation) {
    throw violation;
  }
  return infos;
}

function extractZipEntries(
  bytes: Uint8Array,
  wanted: Set<string>,
  infos: Map<string, ZipEntryInfo>,
  limits: CustomZipLimits,
): Map<string, Uint8Array> {
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(bytes, {
      filter: (file) => {
        const normalized = normalizeZipEntryName(file.name);
        if (!normalized) {
          return false;
        }
        const info = infos.get(normalized);
        return Boolean(
          info &&
            info.rawName === file.name &&
            wanted.has(normalized),
        );
      },
    });
  } catch {
    throw invalidArchive('压缩包解压失败，文件可能已损坏');
  }
  const result = new Map<string, Uint8Array>();
  let totalExtracted = 0;
  for (const normalized of wanted) {
    const info = infos.get(normalized);
    if (!info) {
      continue;
    }
    const data = extracted[info.rawName];
    if (!data) {
      continue;
    }
    if (data.byteLength > limits.maxEntryBytes) {
      throw unsafeArchive(
        `压缩包内单个文件解压后体积超过上限：${normalized}`,
        { entry: normalized, maxEntryBytes: limits.maxEntryBytes },
      );
    }
    totalExtracted += data.byteLength;
    if (totalExtracted > limits.maxTotalBytes) {
      throw unsafeArchive(
        `压缩包解压后总体积超过上限（${limits.maxTotalBytes} 字节）`,
        { maxTotalBytes: limits.maxTotalBytes },
      );
    }
    result.set(normalized, data);
  }
  return result;
}

export function parseLocalZipSource(
  bytes: Uint8Array | Buffer,
  options: LocalZipParseOptions = {},
): PreparedLocalSource {
  const buffer = toUint8Array(bytes);
  if (options.maxUploadBytes !== undefined && buffer.byteLength > options.maxUploadBytes) {
    throw uploadTooLargeError(options.maxUploadBytes);
  }
  if (buffer.byteLength === 0) {
    throw invalidArchive('上传的压缩包为空');
  }
  const limits: CustomZipLimits = {
    ...DEFAULT_CUSTOM_ZIP_LIMITS,
    ...(options.limits ?? {}),
  };
  const infos = inspectZipEntries(buffer, limits);
  const manifestInfo = infos.get(ZIP_MANIFEST_FILENAME);
  if (!manifestInfo) {
    throw invalidArchive('压缩包根目录缺少 manifest.json', {
      missingFiles: [ZIP_MANIFEST_FILENAME],
    });
  }
  const manifestEntries = extractZipEntries(
    buffer,
    new Set([ZIP_MANIFEST_FILENAME]),
    infos,
    limits,
  );
  const manifestBytes = manifestEntries.get(ZIP_MANIFEST_FILENAME);
  if (!manifestBytes) {
    throw invalidArchive('无法读取压缩包中的 manifest.json', {
      missingFiles: [ZIP_MANIFEST_FILENAME],
    });
  }
  if (manifestBytes.byteLength > limits.maxManifestBytes) {
    throw unsafeArchive(
      `manifest.json 体积超过上限（${limits.maxManifestBytes} 字节）`,
      { entry: ZIP_MANIFEST_FILENAME, maxManifestBytes: limits.maxManifestBytes },
    );
  }
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(strFromU8(manifestBytes).replace(/^\uFEFF/, ''));
  } catch (error) {
    throw invalidArchive('manifest.json 不是有效的 JSON', {
      reason: error instanceof Error ? error.message : 'JSON 解析失败',
      file: ZIP_MANIFEST_FILENAME,
    });
  }
  if (!isRecord(manifestRaw)) {
    throw invalidArchive('manifest.json 格式不正确，应为 JSON 对象', {
      file: ZIP_MANIFEST_FILENAME,
    });
  }

  const meta = extractMetadata({
    name: manifestRaw.name,
    author: manifestRaw.author,
    license: manifestRaw.license,
    licenseUrl: manifestRaw.licenseUrl,
    homepageUrl: manifestRaw.homepageUrl,
  });
  const missingFields = [...meta.missingFields];
  const issues = [...meta.issues];
  const rawIcons = manifestRaw.icons;
  if (!Array.isArray(rawIcons)) {
    missingFields.push('icons');
    issues.push({ field: 'icons', message: 'icons 必须为非空的图标数组' });
  } else if (rawIcons.length === 0) {
    missingFields.push('icons');
    issues.push({ field: 'icons', message: 'icons 未包含任何图标' });
  }
  if (missingFields.length > 0 || issues.length > 0) {
    throwMetadataError('图标库清单 manifest.json 校验失败', missingFields, issues);
  }
  const complete = meta as CompleteMetadata;
  const iconList = rawIcons as unknown[];
  if (iconList.length > MAX_SOURCE_ICONS) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_INVALID_CONFIG,
      `图标数量超过上限（${MAX_SOURCE_ICONS}）`,
      { iconCount: iconList.length, maxIcons: MAX_SOURCE_ICONS },
    );
  }

  interface ZipIconRef {
    key: string;
    file: string;
    normalizedFile: string;
    displayName: string;
    width: number | null;
    height: number | null;
    viewBox: string | null;
    tagsText: string;
    category: string | null;
  }
  const iconIssues: SourceValidationIssue[] = [];
  const seenKeys = new Set<string>();
  const refs: ZipIconRef[] = [];
  iconList.forEach((item, index) => {
    const label = `图标 #${index + 1}`;
    if (!isRecord(item)) {
      iconIssues.push({
        field: `icons[${index}]`,
        message: `${label} 必须为对象`,
      });
      return;
    }
    const key = readTrimmedString(item.key);
    if (!key) {
      iconIssues.push({
        field: `icons[${index}].key`,
        message: `${label} 缺少 key`,
      });
      return;
    }
    if (seenKeys.has(key)) {
      iconIssues.push({
        field: `icons[${index}].key`,
        iconKey: key,
        message: `图标标识 ${key} 重复`,
      });
      return;
    }
    seenKeys.add(key);
    const file = readTrimmedString(item.file);
    if (!file) {
      iconIssues.push({
        field: `icons[${index}].file`,
        iconKey: key,
        message: `图标 ${key} 缺少 file 字段`,
      });
      return;
    }
    const normalizedFile = normalizeZipEntryName(file);
    if (!normalizedFile || normalizedFile.endsWith('/')) {
      throw unsafeArchive(`manifest.json 中图标 ${key} 的文件路径不安全：${file}`, {
        iconKey: key,
        file,
        stage: 'archive',
      });
    }
    if (!normalizedFile.toLowerCase().endsWith('.svg')) {
      iconIssues.push({
        field: `icons[${index}].file`,
        iconKey: key,
        file: normalizedFile,
        message: `图标 ${key} 引用的文件必须为 .svg：${file}`,
      });
      return;
    }
    refs.push({
      key,
      file,
      normalizedFile,
      displayName: readTrimmedString(item.displayName) ?? readTrimmedString(item.name) ?? key,
      width: readPositiveNumber(item.width),
      height: readPositiveNumber(item.height),
      viewBox: readTrimmedString(item.viewBox),
      tagsText: normalizeTags(item.tags),
      category: readTrimmedString(item.category),
    });
  });
  if (iconIssues.length > 0) {
    throwMetadataError(
      '图标库清单 manifest.json 校验失败',
      iconIssues.map((issue) => issue.field ?? 'icons'),
      iconIssues,
    );
  }

  const missingFiles = Array.from(
    new Set(refs.filter((ref) => !infos.has(ref.normalizedFile)).map((ref) => ref.normalizedFile)),
  );
  if (missingFiles.length > 0) {
    throw new AppError(
      400,
      SOURCE_ADMIN_ERROR_CODES.SOURCE_ARCHIVE_INVALID,
      `压缩包缺少清单引用的 SVG 文件：${missingFiles.join('、')}`,
      {
        missingFiles,
        issues: refs
          .filter((ref) => missingFiles.includes(ref.normalizedFile))
          .map((ref) => ({
            iconKey: ref.key,
            file: ref.normalizedFile,
            message: `缺少图标文件 ${ref.normalizedFile}`,
          })),
      },
    );
  }

  const wantedFiles = new Set(refs.map((ref) => ref.normalizedFile));
  const extractedFiles = extractZipEntries(buffer, wantedFiles, infos, limits);
  const icons: PreparedSourceIcon[] = refs.map((ref) => {
    const data = extractedFiles.get(ref.normalizedFile);
    if (!data) {
      throw new AppError(
        400,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_ARCHIVE_INVALID,
        `压缩包缺少清单引用的 SVG 文件：${ref.normalizedFile}`,
        { missingFiles: [ref.normalizedFile], iconKey: ref.key, file: ref.normalizedFile },
      );
    }
    const text = strFromU8(data).replace(/^\uFEFF/, '');
    if (!text.trim()) {
      throw new AppError(
        400,
        SOURCE_ADMIN_ERROR_CODES.SOURCE_ICON_INVALID,
        `图标文件 ${ref.normalizedFile} 内容为空`,
        {
          iconKey: ref.key,
          file: ref.normalizedFile,
          reason: 'empty_svg',
          stage: 'sanitize',
        },
      );
    }
    const rawSvg = wrapSvgMarkup(text, {
      width: ref.width,
      height: ref.height,
      viewBox: ref.viewBox,
    });
    return {
      iconKey: ref.key,
      displayName: ref.displayName,
      tagsText: ref.tagsText,
      category: ref.category,
      ...sanitizeIconSvg(rawSvg, { iconKey: ref.key, file: ref.normalizedFile }),
    };
  });

  return {
    kind: 'local_zip',
    name: complete.name,
    author: complete.author,
    license: complete.license,
    licenseUrl: complete.licenseUrl,
    homepageUrl: complete.homepageUrl,
    config: { format: 'rinova-zip' },
    icons,
  };
}

function uploadTooLargeError(maxBytes: number): AppError {
  return new AppError(
    413,
    SOURCE_ADMIN_ERROR_CODES.SOURCE_UPLOAD_TOO_LARGE,
    '上传的图标库文件超过大小上限',
    { maxBytes },
  );
}

function toUint8Array(input: Uint8Array | Buffer): Uint8Array {
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
}

function persistPreparedLocalSource(
  orm: OrmDatabase,
  sqlite: SqliteDatabase,
  prepared: PreparedLocalSource,
  now: number,
): IconSourceItem {
  const codePrefix = prepared.kind === 'local_json' ? 'local-json' : 'local-zip';
  return withImmediateTransaction(sqlite, () => {
    const source = createSourceRecord(orm, {
      kind: prepared.kind,
      code: `${codePrefix}:${createUlid(now)}`,
      name: prepared.name,
      author: prepared.author,
      license: prepared.license,
      licenseUrl: prepared.licenseUrl,
      homepageUrl: prepared.homepageUrl,
      enabled: true,
      isDefaultScope: false,
      config: prepared.config,
      localSynced: true,
      activeSnapshotVer: 1,
      iconCount: prepared.icons.length,
      now,
    });
    const rows = prepared.icons.map((icon) => ({
      id: createUlid(now),
      sourceId: source.id,
      snapshotVer: 1,
      iconKey: icon.iconKey,
      displayName: icon.displayName,
      tagsText: icon.tagsText,
      category: icon.category,
      svgBody: icon.svgBody,
      width: icon.width,
      height: icon.height,
      viewBox: icon.viewBox,
      licenseOverride: null,
    }));
    const batchSize = 200;
    for (let offset = 0; offset < rows.length; offset += batchSize) {
      orm
        .insert(sourceIcons)
        .values(rows.slice(offset, offset + batchSize))
        .run();
    }
    return source;
  });
}

export function createLocalJsonSource(
  orm: OrmDatabase,
  sqlite: SqliteDatabase,
  bytes: Uint8Array | Buffer,
  options: LocalJsonCreateOptions = {},
): IconSourceItem {
  const buffer = toUint8Array(bytes);
  if (options.maxUploadBytes !== undefined && buffer.byteLength > options.maxUploadBytes) {
    throw uploadTooLargeError(options.maxUploadBytes);
  }
  const prepared = parseLocalJsonSource(buffer);
  return persistPreparedLocalSource(orm, sqlite, prepared, options.now ?? Date.now());
}

export function createLocalZipSource(
  orm: OrmDatabase,
  sqlite: SqliteDatabase,
  bytes: Uint8Array | Buffer,
  options: LocalZipCreateOptions = {},
): IconSourceItem {
  const prepared = parseLocalZipSource(bytes, options);
  return persistPreparedLocalSource(orm, sqlite, prepared, options.now ?? Date.now());
}
