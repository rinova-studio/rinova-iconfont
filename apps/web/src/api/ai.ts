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
  format: '模型返回的方案格式不完整或无法解析，请重新生成',
  interrupted: '模型连接中断，请稍后重新生成',
  invalid: '没有候选通过 SVG 校验，请调整描述后重试',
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
  let message = '生成连接中断，请重新生成';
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
      if (event.type === 'candidate') counts.accepted++;
      if (event.type === 'rejected') counts.rejected++;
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
      message = '生成服务响应格式异常，请重新生成';
    }
  } finally {
    record('ai.generate', signal?.aborted ? 'cancelled' : result, trace, counts);
  }
  throw new Error(message);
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
  editIcon(input: AiEditIconInput, signal?: AbortSignal): Promise<AiEditRegionResponse> {
    return apiRequest('/api/ai/edit-icon', {
      method: 'POST',
      signal,
      body: JSON.stringify(input),
    });
  },
  editRegion(input: AiEditRegionInput, signal?: AbortSignal): Promise<AiEditRegionResponse> {
    return apiRequest('/api/ai/edit-region', {
      method: 'POST',
      signal,
      body: JSON.stringify(input),
    });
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
