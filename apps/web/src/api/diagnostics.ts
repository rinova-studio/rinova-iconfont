import type { AiGenerationError } from '@rinova/shared';

const storageKey = 'rinova.diagnostics.v1';
type Stage = 'auth.status' | 'auth.me' | 'auth.redirect' | 'auth.logout' | 'auth.runtime' |
  'auth.download' | 'ai.generate' | 'ai.edit' | 'ai.status';
export type Outcome = AiGenerationError | 'success' | 'network' | 'timeout' | 'service_error' |
  'invalid_response' | 'unauthenticated' | 'disabled_account' | 'request_failed' |
  'account_changed' | 'cancelled' | 'logout' | 'site_restore' | 'initialized' | 'started' | 'signed_out';

export interface Trace {
  requestId: string;
  start: number;
  status: number;
}

export function beginTrace(): Trace {
  return {
    requestId: globalThis.crypto?.randomUUID?.() ?? 'local-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
    start: performance.now(),
    status: 0,
  };
}

export function correlate(trace: Trace, response: Response) {
  trace.status = response.status;
  const id = response.headers.get('x-request-id');
  if (id && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)) {
    trace.requestId = id;
  }
}

export function record(stage: Stage, result: Outcome, trace: Trace, counts?: { accepted: number; rejected: number }) {
  try {
    const raw = localStorage.getItem(storageKey);
    let history: unknown = [];
    if (raw && raw.length < 65536) {
      try { history = JSON.parse(raw); } catch { /* 丢弃损坏的旧记录 */ }
    }
    const rows = Array.isArray(history) ? history.slice(-99) : [];
    rows.push({
      time: new Date().toISOString(), requestId: trace.requestId, stage, result,
      status: trace.status, elapsedMs: Math.round(performance.now() - trace.start),
      accepted: counts?.accepted, rejected: counts?.rejected,
    });
    localStorage.setItem(storageKey, JSON.stringify(rows));
  } catch {
    // 隐私模式或配额不足时不影响请求。
  }
}
