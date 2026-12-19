import type { ApiTokenItem, CreateApiTokenInput, CreateApiTokenResponse } from '@rinova/shared';
import { apiDelete, apiGet, apiPost } from './client';

export const tokensApi = {
  list(): Promise<{ tokens: ApiTokenItem[] }> {
    return apiGet<{ tokens: ApiTokenItem[] }>('/api/profile/tokens');
  },

  create(input: CreateApiTokenInput): Promise<CreateApiTokenResponse> {
    return apiPost<CreateApiTokenResponse>('/api/profile/tokens', input);
  },

  revoke(id: string): Promise<void> {
    return apiDelete<void>(`/api/profile/tokens/${id}`);
  },
};
