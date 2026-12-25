import type {
  AboutInfoResponse,
  AboutStatusResponse,
  MarkReleaseReadResponse,
} from '@rinova/shared';
import { apiGet, apiPost } from './client';

export const aboutApi = {
  getStatus(): Promise<AboutStatusResponse> {
    return apiGet<AboutStatusResponse>('/api/about/status');
  },

  getAbout(): Promise<AboutInfoResponse> {
    return apiGet<AboutInfoResponse>('/api/about');
  },

  markRead(version: string): Promise<MarkReleaseReadResponse> {
    return apiPost<MarkReleaseReadResponse>('/api/about/read', { version });
  },
};
