import { beginTrace, correlate, record, type Trace, type Outcome } from './diagnostics';

export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type AuthLoss = 'unauthenticated' | 'disabled_account';
type UnauthorizedHandler = (reason: AuthLoss, trace: Trace) => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;
let sessionVersion = 0;

export function sessionChanged() {
  sessionVersion++;
}

export function authLoss(error: unknown): AuthLoss | undefined {
  if (!(error instanceof ApiError) || error.status !== 401) return;
  if (error.code === 'UNAUTHENTICATED') return 'unauthenticated';
  if (error.code === 'ACCOUNT_DISABLED') return 'disabled_account';
}

export function failureKind(error: unknown, signal?: AbortSignal): Outcome {
  if (signal?.aborted) return signal.reason?.name === 'TimeoutError' ? 'timeout' : 'cancelled';
  if (!(error instanceof ApiError)) return 'invalid_response';
  if (!error.status) return 'network';
  if (error.status >= 500) return 'service_error';
  return authLoss(error) ?? 'request_failed';
}

function notifyAuthLoss(path: string, error: ApiError, trace: Trace, version: number, download = false) {
  const reason = authLoss(error);
  if (!path.startsWith('/api/') || isAuthEndpoint(path) || version !== sessionVersion) return;
  if (!reason) {
    if (error.status === 401 || error.status >= 500) {
      record(download ? 'auth.download' : 'auth.runtime', failureKind(error), trace);
      if (['REQUEST_FAILED', 'INTERNAL_ERROR', 'SERVICE_UNAVAILABLE', 'BAD_GATEWAY', 'GATEWAY_TIMEOUT'].includes(error.code)) {
        connectionIssue(path, version);
      }
    }
    return;
  }
  record(download ? 'auth.download' : 'auth.runtime', reason, trace);
  unauthorizedHandler?.(reason, trace);
}

let connectionIssueHandler: (() => void) | null = null;

export function setConnectionIssueHandler(handler: (() => void) | null) {
  connectionIssueHandler = handler;
}

function connectionIssue(path: string, version: number) {
  // 会话复核本身不能递归触发复核。
  if (version === sessionVersion && path.startsWith('/api/') && !isAuthEndpoint(path)) {
    connectionIssueHandler?.();
  }
}

let maintenanceHandler: ((active: boolean) => void) | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export function setMaintenanceHandler(handler: ((active: boolean) => void) | null): void {
  maintenanceHandler = handler;
}

function notifyMaintenance(active: boolean): void {
  if (maintenanceHandler) {
    maintenanceHandler(active);
  }
}

function isSiteRestoringResponse(status: number, code: string, data: unknown): boolean {
  if (status !== 503) {
    return false;
  }
  if (code === 'SITE_RESTORING') {
    return true;
  }
  if (typeof data === 'string') {
    return data.includes('SITE_RESTORING');
  }
  if (typeof data === 'object' && data !== null) {
    try {
      return JSON.stringify(data).includes('SITE_RESTORING');
    } catch {
      return false;
    }
  }
  return false;
}

function isAuthEndpoint(path: string): boolean {
  return path.startsWith('/api/auth/');
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  readSuccess?: (response: Response) => Promise<T>,
  trace = beginTrace(),
): Promise<T> {
  const version = sessionVersion;
  const headers = new Headers(options.headers);
  if (
    options.body !== undefined &&
    options.body !== null &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const sessionRequest = !headers.has('Authorization') && options.credentials !== 'omit';
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers,
    });
    correlate(trace, response);
  } catch {
    if (!isAuthEndpoint(path) && (!options.signal?.aborted || options.signal.reason?.name === 'TimeoutError')) {
      record('auth.runtime', options.signal?.aborted ? 'timeout' : 'network', trace);
      if (sessionRequest) connectionIssue(path, version);
    }
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接服务器，请检查网络或稍后重试');
  }

  if (response.ok && readSuccess) {
    notifyMaintenance(false);
    return readSuccess(response);
  }

  if (response.status === 204) {
    notifyMaintenance(false);
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  let data: unknown;
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      if (sessionRequest && response.ok && !options.signal?.aborted) connectionIssue(path, version);
      data = null;
    }
  } else {
    data = await response.text();
    if (sessionRequest && response.ok && contentType.includes('text/html')) connectionIssue(path, version);
  }

  if (!response.ok) {
    const payload = (data as ApiErrorPayload | null)?.error;
    const error = new ApiError(
      response.status,
      payload?.code ?? 'REQUEST_FAILED',
      payload?.message ?? '请求失败，请稍后重试',
      payload?.details,
    );
    if (isSiteRestoringResponse(response.status, error.code, data)) {
      notifyMaintenance(true);
    }
    // 独立 Bearer 令牌失效与浏览器 Cookie 会话无关。
    if (sessionRequest) {
      notifyAuthLoss(path, error, trace, version);
    }
    throw error;
  }

  notifyMaintenance(false);
  return data as T;
}

export function apiGet<T>(path: string): Promise<T> {
  return apiRequest<T>(path, { method: 'GET' });
}

export function apiPost<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function apiPut<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function apiUploadForm<T>(path: string, form: FormData): Promise<T> {
  return apiRequest<T>(path, {
    method: 'POST',
    body: form,
  });
}

export function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export function apiDelete<T>(path: string, body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method: 'DELETE',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export interface ApiDownloadResult {
  blob: Blob;
  filename: string | null;
}

export interface ApiDownloadMetaResult extends ApiDownloadResult {
  headers: Headers;
}

export interface ApiDownloadOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
}

export function parseDownloadFilename(disposition: string): string | null {
  if (!disposition) {
    return null;
  }
  const extended = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition);
  if (extended?.[1]) {
    try {
      const decoded = decodeURIComponent(extended[1].trim().replace(/^"|"$/g, ''));
      if (decoded) {
        return decoded;
      }
    } catch {
      void 0;
    }
  }
  const quoted = /filename="([^"]+)"/i.exec(disposition);
  if (quoted?.[1]) {
    return quoted[1];
  }
  const bare = /filename=([^;]+)/i.exec(disposition);
  if (bare?.[1]) {
    const value = bare[1].trim().replace(/^"|"$/g, '');
    if (value) {
      return value;
    }
  }
  return null;
}

export async function apiDownloadWithMeta(
  path: string,
  options: ApiDownloadOptions = {},
): Promise<ApiDownloadMetaResult> {
  const version = sessionVersion;
  const trace = beginTrace();
  const method = options.method ?? 'GET';
  const headers = new Headers();
  let body: string | undefined;
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      method,
      headers,
      body,
    });
    correlate(trace, response);
  } catch {
    record('auth.download', 'network', trace);
    connectionIssue(path, version);
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接服务器，请检查网络或稍后重试');
  }

  if (!response.ok) {
    const contentType = response.headers.get('content-type') ?? '';
    let data: unknown = null;
    try {
      data = contentType.includes('application/json') ? await response.json() : await response.text();
    } catch {
      data = null;
    }
    const payload = (data as ApiErrorPayload | null)?.error;
    const error = new ApiError(
      response.status,
      payload?.code ?? 'REQUEST_FAILED',
      payload?.message ?? '下载失败，请稍后重试',
      payload?.details,
    );
    if (isSiteRestoringResponse(response.status, error.code, data)) {
      notifyMaintenance(true);
    }
    notifyAuthLoss(path, error, trace, version, true);
    throw error;
  }

  notifyMaintenance(false);
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  return { blob, filename: parseDownloadFilename(disposition), headers: response.headers };
}

export async function apiDownload(
  path: string,
  options: ApiDownloadOptions = {},
): Promise<ApiDownloadResult> {
  const result = await apiDownloadWithMeta(path, options);
  return { blob: result.blob, filename: result.filename };
}
