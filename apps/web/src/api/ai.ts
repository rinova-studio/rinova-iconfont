import type {
  AiCatalog,
  AiChange,
  AiConfigSummary,
  AiConfigToggleInput,
  AiConfigUpdateInput,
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
import { readAiFrames } from '@rinova/shared';
import { apiGet, apiPost, apiPut, apiRequest } from './client';

const generationErrors = {
  interrupted: '模型输出中断或不完整，请重新生成',
  invalid: '没有候选通过 SVG 校验，请调整描述后重试',
  provider: '模型服务返回错误，请检查配置或稍后重试',
};

export async function readGeneration(
  response: Response,
  receive: (event: AiGenerationEvent) => void,
): Promise<void> {
  if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    await response.body?.cancel();
    throw new Error('服务未返回生成流，请检查服务版本');
  }
  let message = '生成连接中断，请重新生成';
  try {
    for await (const frame of readAiFrames(response.body)) {
      const event = JSON.parse(frame) as AiGenerationEvent;
      if (event.type === 'error') {
        message = generationErrors[event.code] ?? message;
        break;
      }
      receive(event);
      if (event.type === 'done') return;
    }
  } catch {
    // 不将原始流、网络异常或 JSON 解析片段直接显示给用户。
  }
  throw new Error(message);
}

export const aiApi = {
  streamGeneration(
    input: AiGenerateInput,
    signal: AbortSignal,
    receive: (event: AiGenerationEvent) => void,
  ): Promise<void> {
    return apiRequest(
      '/api/ai/generate',
      {
        method: 'POST',
        signal,
        headers: { Accept: 'text/event-stream' },
        body: JSON.stringify(input),
      },
      (response) => readGeneration(response, receive),
    );
  },

  getStatus(signal?: AbortSignal): Promise<AiStatusResponse> {
    return apiRequest<AiStatusResponse>('/api/ai/status', { method: 'GET', signal });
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
