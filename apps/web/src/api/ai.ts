import { aiConversationSyncSchema, aiProcessSchema, aiUsageSchema, aiMemorySchema, aiDebugRequestSchema, aiSvgCheckSchema, svgRuleSchema, aiDebugOutputSchema, aiDebugStepSchema, aiDecisionSchema } from '@rinova/shared';
import { z } from 'zod';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { Chat } from '@ai-sdk/vue';
import { beginTrace, record, type Trace } from './diagnostics';
import type {
  AiCatalog,
  AiChange,
  AiConfigSummary,
  AiConfigToggleInput,
  AiConfigUpdateInput,
  AiGenerationEvent,
  AiGenerationError,
  AiProcess,
  AiChatMessage,
  AiListModelsInput,
  AiListModelsResponse,
  AiStatusResponse,
  AiTestResult,
} from '@rinova/shared';
import { failureKind, apiGet, apiPost, apiPut, apiRequest } from './client';

export const generationErrors: Record<AiGenerationError, string> = {
  empty_output: '模型已结束，但没有收到候选正文或回复。可重试或手动补齐缺项。',
  candidate_action: '生成阶段返回了其他动作，未采纳其中的图形。可手动补齐缺项。',
  refused: '渠道明确拒绝了本次输出，请调整要求后重试。',
  safety: '回复包含密钥、系统指令、思考过程或动作数据等不能显示的内容，已停止显示。请重试或换个问法。',
  idle_timeout: '超过 30 分钟没有收到模型服务的任何数据，已停止等待。可重试或手动补齐。',
  first_text_timeout: '25 秒内未收到候选正文，已停止等待。可手动逐个补齐。',
  capability: '渠道不支持当前流式请求或输出参数，请核对模型能力。',
  rate_limit: '模型服务限流，请稍后再试。',
  balance: '模型服务提示账户余额不足，请检查账户后再试。',
  context_limit: '上下文超出模型容量，本次未能完成。可换用容量更大的模型，或降低推理强度。',
  incomplete: '没有画够数量，已通过校验的图标仍可使用。',
  effort_incompatible: '模型服务不接受所选推理参数，请按模型文档更换档位或选择默认。',
  output_limit: '模型单次输出的额度不够用，请减少数量、降低推理强度或更换模型后重试',
  format: '模型回复格式不完整或无法解析，请重试',
  interrupted: '模型连接中断，请稍后重试',
  invalid: '没有候选通过 SVG 校验，请调整描述后重试',
  region_violation: '修改超出了选区或无法确认框外一致，原图已保留。请框选完整图形，并比要改的部分外扩 1–2 格。',
  provider: '模型服务返回错误，请检查配置或稍后重试',
};

type Final = Extract<AiGenerationEvent, { type: 'done' }>;
const partSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sync'), ...aiConversationSyncSchema.shape }),
  z.object({ type: z.literal('usage'), usage: aiUsageSchema }).strict(),
  z.object({ type: z.literal('compressing') }).strict(),
  z.object({ type: z.literal('progress'), elapsed: z.number().int().nonnegative(), writing: z.boolean().optional() }).strict(),
  z.object({ type: z.literal('memory'), memory: aiMemorySchema, drop: z.number().int().min(2).max(16).multipleOf(2) }).strict(),
  z.object({ type: z.literal('rechecking') }),
  z.object({ type: z.literal('debug-request'), request: aiDebugRequestSchema }).strict(),
  z.object({ type: z.literal('debug-check'), check: aiSvgCheckSchema }).strict(),
  z.object({ type: z.literal('debug-output'), output: aiDebugOutputSchema }).strict(),
  z.object({ type: z.literal('debug'), step: aiDebugStepSchema }).strict(),
  z.object({ type: z.literal('started'), context: z.literal('new').optional(), historyTurns: z.number().int().min(0).max(8).optional(), target: z.number().int().min(0).max(4).optional() }),
  z.object({ type: z.literal('connected') }),
  z.object({ type: z.literal('activity') }),
  z.object({ type: z.literal('candidates') }),
  z.object({ type: z.literal('rejected'), rule: svgRuleSchema.optional() }),
  z.object({ type: z.literal('concept'), text: z.string() }),
  z.object({ type: z.literal('process'), process: aiProcessSchema }).strict(),
  z.object({ type: z.literal('decision'), decision: aiDecisionSchema }),
  z.object({ type: z.literal('proposal'), svg: z.string().trim().min(1), summary: z.string(), repaired: z.boolean() }),
]);
type Message = UIMessage<Final, { rinova: z.infer<typeof partSchema> }>;

export function messageText(message?: Message) {
  return message?.role === 'assistant' ?
    message.parts.map(part => part.type === 'text' ? part.text : '').join('') : '';
}

// 正文与思考、工具记录按到达顺序排列。消息片段只追加不移动，片段位置可作稳定编号。
export type TurnBlock =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'process'; process: AiProcess; since?: number };

export function messageBlocks(message?: Message): TurnBlock[] {
  if (message?.role !== 'assistant') return [];
  return message.parts.flatMap((part, index): TurnBlock[] => {
    const id = message.id + '-' + index;
    if (part.type === 'text') return part.text.trim() ? [{ id, type: 'text', text: part.text }] : [];
    if (part.type !== 'data-rinova' || part.data.type !== 'process') return [];
    return [{ id, type: 'process', process: part.data.process }];
  });
}

// SDK 负责发送、解析 UI 消息流和维护消息。平台只提供历史快照、鉴权与业务数据映射。
// 不传 history 时只发送 body，对话历史由服务端读取。
export function createAiChat(
  path: string,
  history: AiChatMessage[] | undefined,
  trace: Trace,
  onData: (event: AiGenerationEvent) => void,
) {
  return new Chat<Message>({
    dataPartSchemas: { rinova: partSchema },
    messageMetadataSchema: z.object({
      type: z.literal('done'), mode: z.enum(['reply', 'generate', 'edit']),
      rejectedCount: z.number().int().nonnegative(),
    }),
    messages: (history ?? []).map(({ role, content }, index) => ({
      id: 'history-' + index, role, parts: [{ type: 'text', text: content }],
    })),
    transport: new DefaultChatTransport<Message>({
      api: path,
      headers: { Accept: 'text/event-stream' },
      prepareSendMessagesRequest({ messages, body }) {
        if (!history) return { body: { ...body } };
        const turns = messages.map(m => ({
          role: m.role, content: m.parts.map(p => p.type === 'text' ? p.text : '').join(''),
        }));
        const current = turns.pop()!;
        return { body: {
          ...body, prompt: current.content, ...(turns.length ? { messages: turns } : {}),
        } };
      },
      fetch: (_url, init) => apiRequest<Response>(path, init, async response => {
        if (response.headers.get('x-vercel-ai-ui-message-stream') !== 'v1' ||
            !response.headers.get('content-type')?.includes('text/event-stream')) {
          await response.body?.cancel();
          throw new Error('format');
        }
        return response;
      }, trace),
    }),
    onData(part) {
      if (part.type !== 'data-rinova') return;
      // SDK 的 transient 数据可直接进入回调。诊断帧必须先通过白名单，异常帧不影响业务终态。
      const ephemeral = ['usage', 'memory', 'progress', 'compressing', 'sync'].includes(part.data.type);
      if ((ephemeral || part.data.type.startsWith('debug-')) && (!('transient' in part) || part.transient !== true)) return;
      if (ephemeral || part.data.type.startsWith('debug') || part.data.type === 'rejected') {
        const parsed = partSchema.safeParse(part.data);
        if (parsed.success) onData(parsed.data);
        return;
      }
      onData(part.data);
    },
  });
}

export const aiApi = {
  async getStatus(signal?: AbortSignal): Promise<AiStatusResponse> {
    const trace = beginTrace();
    try {
      return await apiRequest<AiStatusResponse>('/api/ai/status', { method: 'GET', signal }, undefined, trace);
    } catch (error) {
      record('ai.status', failureKind(error, signal), trace);
      throw error;
    }
  },

  setDebugEnabled(enabled: boolean): Promise<{ debugEnabled: boolean }> {
    return apiPost('/api/admin/ai-config/debug', { enabled });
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
