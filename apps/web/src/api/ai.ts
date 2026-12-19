import type {
  AiConfigSummary,
  AiConfigToggleInput,
  AiConfigUpdateInput,
  AiEditRegionInput,
  AiEditRegionResponse,
  AiGenerateInput,
  AiGenerateResponse,
  AiStatusResponse,
  AiTestResult,
} from '@rinova/shared';
import { apiGet, apiPost, apiPut } from './client';

export const aiApi = {
  getStatus(): Promise<AiStatusResponse> {
    return apiGet<AiStatusResponse>('/api/ai/status');
  },

  generate(input: AiGenerateInput): Promise<AiGenerateResponse> {
    return apiPost<AiGenerateResponse>('/api/ai/generate', input);
  },

  editRegion(input: AiEditRegionInput): Promise<AiEditRegionResponse> {
    return apiPost<AiEditRegionResponse>('/api/ai/edit-region', input);
  },

  adminGetConfig(): Promise<{ config: AiConfigSummary }> {
    return apiGet<{ config: AiConfigSummary }>('/api/admin/ai-config');
  },

  adminUpdateConfig(input: AiConfigUpdateInput): Promise<{ config: AiConfigSummary }> {
    return apiPut<{ config: AiConfigSummary }>('/api/admin/ai-config', input);
  },

  adminTestConfig(): Promise<{ config: AiConfigSummary; result: AiTestResult }> {
    return apiPost<{ config: AiConfigSummary; result: AiTestResult }>('/api/admin/ai-config/test');
  },

  adminToggleConfig(input: AiConfigToggleInput): Promise<{ config: AiConfigSummary }> {
    return apiPost<{ config: AiConfigSummary }>('/api/admin/ai-config/toggle', input);
  },
};
