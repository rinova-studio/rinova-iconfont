import { beginTrace, record, type Trace, type Outcome } from './diagnostics';
import type {
  AiCatalog,
  AiChange,
  AiConfigSummary,
  AiConfigToggleInput,
  AiConfigUpdateInput,
  AiEditIconInput,
  AiEditRegionInput,
  AiEditRegionResponse,
  AiGenerateInput,
  AiGenerationEvent,
  AiGenerateResponse,
  AiListModelsInput,
  AiListModelsResponse,
  AiStatusResponse,
  AiTestResult,
} from '@rinova/shared';
import { AiFrameError, readAiFrames } from '@rinova/shared';
import { failureKind, apiGet, apiPost, apiPut, apiRequest } from './client';

const generationErrors = {
  effort_incompatible: '模型服务不接受所选推理参数，请按模型文档更换档位或选择默认。',
  output_limit: '模型已达到输出上限，请简化描述或更换模型后重试',
  format: '模型回复格式不完整或无法解析，请重试',
  interrupted: '模型连接中断，请稍后重试',
  invalid: '没有候选通过 SVG 校验，请调整描述后重试',
  region_violation: '修改超出了选区或无法确认框外一致，原图已保留。请重新框选完整图形。',
  provider: '模型服务返回错误，请检查配置或稍后重试',
};

export async function readGeneration(
  response: Response,
  receive: (event: AiGenerationEvent) => void,
  trace: Trace = beginTrace(),
  signal?: AbortSignal,
): Promise<void> {
  const counts = { accepted: 0, rejected: 0 };
  let result: Outcome = 'interrupted';
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    record('ai.generate', 'invalid_response', trace, counts);
    await response.body?.cancel();
    throw new Error('服务未返回生成流，请检查服务版本');
  }
  let message = generationErrors.interrupted;
  let hasReply = false;
  try {
    for await (const frame of readAiFrames(response.body)) {
      if (signal?.aborted) break;
      const event = JSON.parse(frame) as AiGenerationEvent;
      if (event.type === 'error') {
        if (typeof event.code === 'string' && Object.hasOwn(generationErrors, event.code)) {
          result = event.code;
          message = generationErrors[event.code];
        } else result = 'invalid_response';
        break;
      }
      if (event.type === 'started') record('ai.generate', 'started', trace, counts);
      if (event.type === 'reply') {
        if (typeof event.text !== 'string') throw new AiFrameError('format');
        hasReply = !!event.text.trim();
      }
      if (event.type === 'candidate') counts.accepted++;
      if (event.type === 'rejected') counts.rejected++;
      if (event.type === 'done' && event.mode !== undefined) {
        const valid = event.mode === 'reply'
          ? hasReply && !counts.accepted && !counts.rejected && event.rejectedCount === 0
          : event.mode === 'generate' && counts.accepted > 0;
        if (!valid) throw new AiFrameError('format');
      }
      receive(event);
      if (event.type === 'done') {
        result = 'success';
        return;
      }
    }
  } catch (error) {
    if (error instanceof AiFrameError && error.reason === 'provider') {
      result = 'provider';
      message = generationErrors.provider;
    }
    if (error instanceof SyntaxError || (error instanceof AiFrameError && error.reason === 'format')) {
      result = 'invalid_response';
      message = '服务响应格式异常，请重试';
    }
  } finally {
    record('ai.generate', signal?.aborted ? 'cancelled' : result, trace, counts);
  }
  throw new Error(message);
}

export async function readEditStream(
  response: Response,
  receive: (event: AiGenerationEvent) => void,
  trace: Trace = beginTrace(),
  signal?: AbortSignal,
): Promise<AiEditRegionResponse> {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const json = await response.json().catch(() => null) as AiEditRegionResponse | null;
    const hasSvg = typeof json?.svg === 'string' && !!json.svg.trim();
    const hasReply = typeof json?.reply === 'string' && !!json.reply.trim();
    const expected = hasSvg ? 'edit' : 'reply';
    if (!json || (!hasSvg && !hasReply) || (json.mode !== undefined && json.mode !== expected)) {
      record('ai.edit', 'invalid_response', trace);
      throw new Error('调整服务响应格式异常，已保留原稿');
    }
    record('ai.edit', 'success', trace);
    return json;
  }
  if (!response.body || !contentType.includes('text/event-stream')) {
    record('ai.edit', 'invalid_response', trace);
    await response.body?.cancel();
    throw new Error('服务未返回修改流，请检查服务版本');
  }
  let result: Outcome = 'interrupted';
  let message = '调整连接中断，原图已保留';
  let reasoning = '';
  let reply = '';
  let proposal: { svg: string; summary: string; repaired: boolean } | null = null;
  try {
    for await (const frame of readAiFrames(response.body)) {
      if (signal?.aborted) break;
      const event = JSON.parse(frame) as AiGenerationEvent;
      if (event.type === 'error') {
        if (typeof event.code === 'string' && Object.hasOwn(generationErrors, event.code)) {
          result = event.code;
          message =
            event.code === 'invalid'
              ? '修改结果未通过安全或 24×24 画板校验，已保留原稿'
              : generationErrors[event.code];
        } else {
          result = 'invalid_response';
        }
        break;
      }
      if (event.type === 'started') record('ai.edit', 'started', trace);
      if (event.type === 'reasoning') reasoning = event.text;
      if (event.type === 'reply') {
        if (typeof event.text !== 'string') throw new AiFrameError('format');
        reply = event.text;
      }
      if (event.type === 'proposal') {
        if (typeof event.svg !== 'string' || !event.svg.trim()) throw new AiFrameError('format');
        proposal = {
          svg: event.svg,
          summary: event.summary,
          repaired: event.repaired,
        };
      }
      if (event.type !== 'done') {
        receive(event);
        continue;
      }
      const expected = proposal ? 'edit' : 'reply';
      if ((!proposal && !reply.trim()) || (event.mode !== undefined && event.mode !== expected)) {
        throw new AiFrameError('format');
      }
      receive(event);
      result = 'success';
      return {
        mode: expected,
        ...(reply ? { reply } : {}),
        ...(reasoning ? { reasoning } : {}),
        svg: proposal?.svg ?? '',
        summary: proposal?.summary ?? reply,
        repaired: proposal?.repaired ?? false,
      };
    }
  } catch (error) {
    if (error instanceof AiFrameError && error.reason === 'provider') {
      result = 'provider';
      message = generationErrors.provider;
    }
    if (error instanceof SyntaxError || (error instanceof AiFrameError && error.reason === 'format')) {
      result = 'invalid_response';
      message = '调整服务响应格式异常，已保留原稿';
    }
  } finally {
    record('ai.edit', signal?.aborted ? 'cancelled' : result, trace);
  }
  throw new Error(message);
}

async function streamEditRequest(
  path: '/api/ai/edit-icon' | '/api/ai/edit-region',
  input: AiEditIconInput | AiEditRegionInput,
  signal: AbortSignal | undefined,
  receive: (event: AiGenerationEvent) => void,
): Promise<AiEditRegionResponse> {
  const trace = beginTrace();
  try {
    return await apiRequest(
      path,
      {
        method: 'POST',
        signal,
        headers: { Accept: 'text/event-stream' },
        body: JSON.stringify(input),
      },
      (response) => readEditStream(response, receive, trace, signal),
      trace,
    );
  } catch (error) {
    if (!trace.status || trace.status >= 400) {
      record('ai.edit', failureKind(error, signal), trace);
    }
    throw error;
  }
}

export const aiApi = {
  async streamGeneration(
    input: AiGenerateInput,
    signal: AbortSignal,
    receive: (event: AiGenerationEvent) => void,
  ): Promise<void> {
    const trace = beginTrace();
    try {
      await apiRequest(
        '/api/ai/generate',
        {
          method: 'POST', signal, headers: { Accept: 'text/event-stream' },
          body: JSON.stringify(input),
        },
        response => readGeneration(response, receive, trace, signal),
        trace,
      );
    } catch (error) {
      if (!trace.status || trace.status >= 400) record('ai.generate', failureKind(error, signal), trace);
      throw error;
    }
  },

  async getStatus(signal?: AbortSignal): Promise<AiStatusResponse> {
    const trace = beginTrace();
    try {
      return await apiRequest<AiStatusResponse>('/api/ai/status', { method: 'GET', signal }, undefined, trace);
    } catch (error) {
      record('ai.status', failureKind(error, signal), trace);
      throw error;
    }
  },

  generate(input: AiGenerateInput): Promise<AiGenerateResponse> {
    return apiPost<AiGenerateResponse>('/api/ai/generate', input);
  },

  checkCanvas(svg: string): Promise<{ ok: boolean }> {
    return apiPost('/api/ai/check-canvas', { svg });
  },
  catalog(): Promise<AiCatalog> {
    return apiGet('/api/admin/ai-config/catalog');
  },
  change(revision: number, change: AiChange): Promise<AiCatalog> {
    return apiPost('/api/admin/ai-config/catalog', { revision, change });
  },
  editIcon(
    input: AiEditIconInput,
    signal?: AbortSignal,
    receive?: (event: AiGenerationEvent) => void,
  ): Promise<AiEditRegionResponse> {
    if (!receive) {
      return apiRequest('/api/ai/edit-icon', {
        method: 'POST',
        signal,
        body: JSON.stringify(input),
      });
    }
    return streamEditRequest('/api/ai/edit-icon', input, signal, receive);
  },
  editRegion(
    input: AiEditRegionInput,
    signal?: AbortSignal,
    receive?: (event: AiGenerationEvent) => void,
  ): Promise<AiEditRegionResponse> {
    if (!receive) {
      return apiRequest('/api/ai/edit-region', {
        method: 'POST',
        signal,
        body: JSON.stringify(input),
      });
    }
    return streamEditRequest('/api/ai/edit-region', input, signal, receive);
  },

  adminGetConfig(): Promise<{ config: AiConfigSummary }> {
    return apiGet<{ config: AiConfigSummary }>('/api/admin/ai-config');
  },

  adminUpdateConfig(input: AiConfigUpdateInput): Promise<{ config: AiConfigSummary }> {
    return apiPut<{ config: AiConfigSummary }>('/api/admin/ai-config', input);
  },

  adminListModels(input: AiListModelsInput): Promise<AiListModelsResponse> {
    return apiPost<AiListModelsResponse>('/api/admin/ai-config/models', input);
  },

  adminTestConfig(): Promise<{ config: AiConfigSummary; result: AiTestResult }> {
    return apiPost<{ config: AiConfigSummary; result: AiTestResult }>('/api/admin/ai-config/test');
  },

  adminToggleConfig(input: AiConfigToggleInput): Promise<{ config: AiConfigSummary }> {
    return apiPost<{ config: AiConfigSummary }>('/api/admin/ai-config/toggle', input);
  },
};
