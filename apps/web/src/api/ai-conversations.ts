import type {
  AiCommitInput, AiCommitResponse, AiConversationDetail, AiConversationSummary, AiTuneResponse, IconTune,
} from '@rinova/shared';
import { apiDelete, apiGet, apiPost, apiRequest } from './client';

const base = (projectId: string) => '/api/projects/' + encodeURIComponent(projectId) + '/ai-conversations';
const COMMIT_TIMEOUT = 60_000;
const item = (projectId: string, id: string) => base(projectId) + '/' + encodeURIComponent(id);

// 发送消息走流式接口，见 use-ai-request。这里只有读取、归档、删除、手调和入稿。
export const aiConversationsApi = {
  async list(projectId: string): Promise<AiConversationSummary[]> {
    return (await apiGet<{ conversations: AiConversationSummary[] }>(base(projectId))).conversations;
  },
  detail(projectId: string, id: string): Promise<AiConversationDetail> {
    return apiGet(item(projectId, id));
  },
  async setArchived(projectId: string, id: string, archived: boolean): Promise<AiConversationSummary> {
    const path = item(projectId, id) + (archived ? '/archive' : '/unarchive');
    return (await apiPost<{ conversation: AiConversationSummary }>(path)).conversation;
  },
  remove(projectId: string, id: string): Promise<void> {
    return apiDelete(item(projectId, id));
  },
  tune(projectId: string, id: string, iconId: string, tune: IconTune): Promise<AiTuneResponse> {
    return apiPost(item(projectId, id) + '/icons/' + encodeURIComponent(iconId) + '/tune', { tune });
  },
  // 超时后结果不明，由界面提示先核对草稿，不自动重发。
  commit(projectId: string, id: string, input: AiCommitInput): Promise<AiCommitResponse> {
    return apiRequest(item(projectId, id) + '/commit', {
      method: 'POST', body: JSON.stringify(input), signal: AbortSignal.timeout(COMMIT_TIMEOUT),
    });
  },
};
