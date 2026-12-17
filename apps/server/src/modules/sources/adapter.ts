import type {
  IconLibrarySourceKind,
  SourceFetchIconsResponse,
  SourceIconItem,
} from './types.js';

export const SOURCE_ERROR_CODES = {
  SOURCE_NOT_FOUND: 'SOURCE_NOT_FOUND',
  SOURCE_CODE_TAKEN: 'SOURCE_CODE_TAKEN',
  SOURCE_DISABLED: 'SOURCE_DISABLED',
  SOURCE_NOT_SYNCED: 'SOURCE_NOT_SYNCED',
  SOURCE_NOT_SUPPORTED: 'SOURCE_NOT_SUPPORTED',
  SOURCE_INVALID_METADATA: 'SOURCE_INVALID_METADATA',
  SOURCE_INVALID_CONFIG: 'SOURCE_INVALID_CONFIG',
  SOURCE_INVALID_RESPONSE: 'SOURCE_INVALID_RESPONSE',
  SOURCE_UNAVAILABLE: 'SOURCE_UNAVAILABLE',
  SOURCE_TIMEOUT: 'SOURCE_TIMEOUT',
  SOURCE_ICON_NOT_FOUND: 'SOURCE_ICON_NOT_FOUND',
  SOURCE_SEARCH_FAILED: 'SOURCE_SEARCH_FAILED',
  ALL_SELECTED_SOURCES_DISABLED: 'ALL_SELECTED_SOURCES_DISABLED',
} as const;

export type SourceErrorCode = (typeof SOURCE_ERROR_CODES)[keyof typeof SOURCE_ERROR_CODES];

export const DEFAULT_SOURCE_TIMEOUT_MS = 5000;

export class SourceAdapterError extends Error {
  readonly code: SourceErrorCode | string;
  readonly sourceId: string | null;
  readonly details?: unknown;

  constructor(
    code: SourceErrorCode | string,
    message: string,
    options: { sourceId?: string; details?: unknown; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'SourceAdapterError';
    this.code = code;
    this.sourceId = options.sourceId ?? null;
    this.details = options.details;
  }
}

export interface AdapterContext {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface AdapterSearchRequest extends AdapterContext {
  query: string;
  start: number;
  limit: number;
}

export interface AdapterSearchResult {
  results: SourceIconItem[];
  total: number;
  hasMore: boolean;
}

export interface AdapterFetchIconsRequest extends AdapterContext {
  iconKeys: string[];
}

export interface AdapterSyncRequest extends AdapterContext {
  snapshotVer?: number;
  selectedIconKeys?: string[];
}

export interface AdapterSyncResult {
  snapshotVer: number;
  iconCount: number;
}

export interface IconSourceAdapter {
  readonly sourceId: string;
  readonly kind: IconLibrarySourceKind;
  search(request: AdapterSearchRequest): Promise<AdapterSearchResult>;
  fetchIcons(request: AdapterFetchIconsRequest): Promise<SourceFetchIconsResponse>;
  sync?(request?: AdapterSyncRequest): Promise<AdapterSyncResult>;
}

export interface SourceTimeoutOptions {
  timeoutMs?: number;
  sourceId?: string;
  signal?: AbortSignal;
}

export async function withSourceTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: SourceTimeoutOptions = {},
): Promise<T> {
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_SOURCE_TIMEOUT_MS);
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = (): void => {
    controller.abort();
  };
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    return await operation(controller.signal);
  } catch (error) {
    if (timedOut) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_TIMEOUT,
        '图标源请求超时',
        { sourceId: options.sourceId, cause: error },
      );
    }
    if (controller.signal.aborted) {
      throw new SourceAdapterError(
        SOURCE_ERROR_CODES.SOURCE_UNAVAILABLE,
        '图标源请求已取消',
        { sourceId: options.sourceId, cause: error },
      );
    }
    if (error instanceof SourceAdapterError) {
      throw error;
    }
    throw new SourceAdapterError(
      SOURCE_ERROR_CODES.SOURCE_UNAVAILABLE,
      error instanceof Error ? error.message : '图标源请求失败',
      { sourceId: options.sourceId, cause: error },
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}
