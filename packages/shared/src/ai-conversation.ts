import { z } from 'zod';
import {
  AI_REPLY_MESSAGE_MAX, AI_USER_MESSAGE_MAX, aiRegionSelectionSchema, reasoningEffortSchema, type AiChatMessage,
} from './ai.js';
import { aiMemorySchema } from './ai-context.js';
import { aiProcessSchema } from './ai-process.js';
import { iconTuneSchema } from './icon-tune.js';
import { iconSlugSchema, type SlugHistoryInfo } from './icons.js';

const id = z.string().trim().min(1).max(40);
const time = z.number().int().nonnegative();

export const AI_PROMPT_MAX = 400;
export const AI_COMPARE_MAX = 4;
export const AI_ICON_CODE_MAX = 40;

export const aiConversationSchema = z.object({
  id,
  projectId: id,
  title: z.string(),
  status: z.enum(['active', 'archived']),
  iconCount: z.number().int().nonnegative(),
  // 正在处理一次发送。同一对话同时只处理一次。
  running: z.boolean(),
  createdAt: time,
  updatedAt: time,
});
export type AiConversationSummary = z.infer<typeof aiConversationSchema>;

export const aiConversationIconSchema = z.object({
  id,
  messageId: id,
  // 对话内唯一的编号，引用只认编号。
  code: z.string().min(2).max(AI_ICON_CODE_MAX),
  kind: z.enum(['original', 'derived', 'refined', 'tuned']),
  parentId: id.nullable(),
  name: z.string(),
  slug: z.string(),
  note: z.string(),
  topic: z.string(),
  svg: z.string().min(1),
  tune: iconTuneSchema.nullable(),
  // 已被引用、衍生或入稿，图形不再改动。
  locked: z.boolean(),
  turn: z.number().int().positive(),
  committedIconId: id.nullable(),
  createdAt: time,
});
export type AiConversationIcon = z.infer<typeof aiConversationIconSchema>;

export const aiMessageBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('process'), process: aiProcessSchema }),
]);
export type AiMessageBlock = z.infer<typeof aiMessageBlockSchema>;

// 对话里等用户回答的问题。answer 写入后不再可选。
export const aiMessageDecisionSchema = z.object({
  kind: z.enum(['count', 'source', 'missing', 'discussion']),
  // 用户要的枚数超过上限时的原值。
  asked: z.number().optional(),
  // 目标还没确定、枚数已经明确。
  count: z.number().int().min(1).max(4).optional(),
  requirement: z.string().optional(),
  targets: z.array(id).max(8).optional(),
  missing: z.array(z.string()).optional(),
  options: z.array(z.string()).optional(),
  answer: z.string().optional(),
});
export type AiMessageDecision = z.infer<typeof aiMessageDecisionSchema>;

export const aiConversationMessageSchema = z.object({
  id,
  seq: z.number().int().positive(),
  turn: z.number().int().nonnegative(),
  role: z.enum(['user', 'assistant', 'system']),
  status: z.enum(['running', 'done', 'stopped', 'failed']),
  // 用户原话或系统记录。助手正文在 blocks 中，与过程记录保持到达顺序。
  content: z.string(),
  createdAt: time,
  refs: z.array(z.object({ code: z.string(), name: z.string(), iconId: id.nullable() })).optional(),
  style: z.string().optional(),
  reference: z.object({ id, name: z.string() }).optional(),
  region: aiRegionSelectionSchema.optional(),
  blocks: z.array(aiMessageBlockSchema).optional(),
  decision: aiMessageDecisionSchema.optional(),
  // 本轮要画的总数。补缺并入同一条消息，目标不变。
  target: z.number().int().min(1).max(4).optional(),
  sourceId: id.optional(),
  rejected: z.number().int().nonnegative().optional(),
  error: z.string().optional(),
  // 可以按原要求补齐或重试。
  resumable: z.boolean().optional(),
});
export type AiConversationMessage = z.infer<typeof aiConversationMessageSchema>;

// 服务端已经落库的变化。消息与图标按 ID 合并，未出现的部分保持不变。
export const aiConversationSyncSchema = z.object({
  conversation: aiConversationSchema,
  messages: z.array(aiConversationMessageSchema).optional(),
  icons: z.array(aiConversationIconSchema).optional(),
  memory: aiMemorySchema.optional(),
});
export type AiConversationSync = z.infer<typeof aiConversationSyncSchema>;
export type AiConversationDetail = Required<AiConversationSync>;

const request = {
  projectId: id,
  // 新对话由界面先生成 ID，首条消息落库时才建立。
  conversationId: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, '对话编号无效'),
  modelKey: z.string().min(1).optional(),
  reasoningEffort: reasoningEffortSchema.optional(),
  debug: z.boolean().optional(),
  debugOutput: z.boolean().optional(),
};
const prompt = z.string().trim().max(AI_PROMPT_MAX, '一次最多输入 400 个字符');
// 输入文字、点选答案和补齐三选一。
export const aiTurnSchema = z.object({
  ...request,
  prompt: prompt.optional(),
  answer: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('count'), messageId: id, count: z.number().int().min(1).max(4) }).strict(),
    z.object({ kind: z.literal('source'), messageId: id, iconId: id }).strict(),
    z.object({ kind: z.literal('option'), messageId: id, option: z.string().trim().min(1).max(32) }).strict(),
  ]).optional(),
  // 按原要求补齐或重试的助手消息。
  resume: id.optional(),
  style: z.string().trim().max(120, '风格偏好不能超过 120 个字符').optional(),
  referenceIconId: id.optional(),
  // 只说明用户正在看什么，不等于引用。
  focusIconId: id.optional(),
  compareIconIds: z.array(id).max(AI_COMPARE_MAX).optional(),
}).strict().refine(input => [input.prompt, input.answer, input.resume].filter(Boolean).length === 1, '请输入对话内容或图标描述');
export type AiTurnInput = z.infer<typeof aiTurnSchema>;

export const aiRefineSchema = z.object({
  ...request,
  prompt: prompt.min(1, '请输入修改要求'),
  iconId: id,
  selection: aiRegionSelectionSchema,
}).strict();
export type AiRefineInput = z.infer<typeof aiRefineSchema>;

export const aiTuneSchema = z.object({ tune: iconTuneSchema }).strict();
export type AiTuneInput = z.infer<typeof aiTuneSchema>;
export interface AiTuneResponse { iconId: string; sync: AiConversationSync }

export const aiCommitSchema = z.object({
  items: z.array(z.object({
    iconId: id,
    displayName: z.string().trim().min(1, '请填写显示名称').max(40, '显示名称不能超过 40 个字符'),
    slug: iconSlugSchema,
    confirmHistoryReuse: z.boolean().optional(),
  }).strict()).min(1, '至少选择一个图标').max(500, '单次最多加入 500 个图标')
    .refine(items => new Set(items.map(item => item.iconId)).size === items.length, '同一个图标不能重复提交'),
  groupId: id.optional(),
}).strict();
export type AiCommitInput = z.infer<typeof aiCommitSchema>;
export interface AiCommitResultItem {
  iconId: string;
  // existing 表示之前已经加入，本次没有重复写入。
  status: 'created' | 'existing' | 'failed';
  reason?: 'SLUG_CONFLICT' | 'HISTORY_REUSE_UNCONFIRMED' | 'DUPLICATE_GRAPHIC';
  message?: string;
  history?: SlugHistoryInfo;
}
export interface AiCommitResponse { results: AiCommitResultItem[]; sync: AiConversationSync }

const mentionPattern = /@([^\s@#]*)#([A-Z]{1,3}\d{1,3}(?:-[RT]?\d{1,3})*)/gi;
export interface AiIconMention { index: number; text: string; name: string; code: string }

// 名称只供阅读，定位图标只看编号。
export function parseIconMentions(text: string): AiIconMention[] {
  return [...text.matchAll(mentionPattern)].map(match => ({
    index: match.index, text: match[0], name: match[1]!, code: match[2]!.toUpperCase(),
  }));
}
export function withoutIconMentions(text: string): string {
  return text.replace(mentionPattern, ' ');
}
export function iconMention(icon: Pick<AiConversationIcon, 'name' | 'code'>): string {
  return '@' + icon.name.replace(/[\s@#]+/g, '') + '#' + icon.code;
}

export function conversationTitle(text: string): string {
  const plain = text.replace(mentionPattern, '$1').replace(/\s+/g, ' ').trim();
  const sentence = plain.split(/[。！？!?；;]/).find(part => part.trim())?.trim() ?? '';
  return [...sentence].slice(0, 14).join('').trim() || '新对话';
}

// 没说完或过长的回复要注明，避免模型把断开的地方当成原话的结尾。
export function contextReply(text: string, incomplete?: boolean): string {
  if (!incomplete && text.length <= AI_REPLY_MESSAGE_MAX) return text;
  const note = incomplete ? '\n\n（这条回复中途停止，没有说完）' : '\n\n（后文较长，已省略）';
  return text.slice(0, AI_REPLY_MESSAGE_MAX - note.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + note;
}

export function messageReply(message: Pick<AiConversationMessage, 'blocks'>): string {
  return (message.blocks ?? []).flatMap(block => block.type === 'text' && block.text.trim() ? [block.text.trim()] : [])
    .join('\n\n');
}

// 模型看到的本轮结果。图形不随历史发送，用编号和名称说明画了什么、还差多少。
function turnOutcome(message: AiConversationMessage, icons: readonly AiConversationIcon[]): string {
  const reply = messageReply(message);
  const own = icons.filter(icon => icon.messageId === message.id && icon.kind !== 'tuned');
  const missing = message.target ? message.target - own.length : 0;
  const parts = [
    reply,
    own.length ? '已画好 ' + own.length + ' 个：' + own.map(icon =>
      '#' + icon.code + ' ' + icon.name + (icon.note ? '（' + icon.note + '）' : '')).join('、') + '。' : '',
    missing > 0 ? '还差 ' + missing + ' 个没有完成。' : '',
  ].filter(Boolean);
  if (!parts.length) return message.status === 'stopped' ? '（这一轮已停止，没有完成）' : '（这一轮没有完成）';
  return contextReply(parts.join('\n'), !!reply && !message.target && message.status !== 'done');
}

// 每轮固定得到一问一答，已整理轮次可以直接按轮次对应。
export function conversationHistory(
  messages: readonly AiConversationMessage[],
  icons: readonly AiConversationIcon[],
  range: { after?: number; before?: number } = {},
): AiChatMessage[] {
  const { after = 0, before = Infinity } = range;
  const turns = new Map<number, { user?: AiConversationMessage; assistant?: AiConversationMessage }>();
  for (const message of messages) {
    if (message.role === 'system' || message.turn <= after || message.turn >= before) continue;
    const turn = turns.get(message.turn) ?? {};
    turn[message.role] = message;
    turns.set(message.turn, turn);
  }
  return [...turns].sort((a, b) => a[0] - b[0]).flatMap(([, { user, assistant }]): AiChatMessage[] => {
    const notes = user && [
      user.style ? '风格偏好：' + user.style : '',
      user.reference ? '参考项目图标：' + user.reference.name : '',
      user.region ? '局部精修选区：' + [user.region.x, user.region.y, user.region.width, user.region.height].join(', ') : '',
    ].filter(Boolean).join('；');
    const content = (user?.content.trim() || '（没有内容）') + (notes ? '\n（' + notes + '）' : '');
    return [
      { role: 'user', content: content.slice(0, AI_USER_MESSAGE_MAX) },
      { role: 'assistant', content: assistant ? turnOutcome(assistant, icons) : '（这一轮没有完成）' },
    ];
  });
}

export const AI_SCENE_ICON_LIMIT = 60;
export interface AiScene {
  icons: readonly AiConversationIcon[];
  refs?: readonly string[];
  focus?: string;
  compare?: readonly string[];
}

// 图标清单只带编号和文字说明。更早的图标用数量提示，本条明确引用的始终列出。
export function sceneText({ icons, refs = [], focus, compare = [] }: AiScene): string {
  if (!icons.length) return '';
  const codes = new Map(icons.map(icon => [icon.id, icon.code]));
  const recent = new Set(icons.slice(-AI_SCENE_ICON_LIMIT));
  const listed = icons.filter(icon => recent.has(icon) || refs.includes(icon.id));
  const pick = (ids: readonly string[]) => ids.flatMap(value => codes.get(value) ?? []);
  return '对话里已有的图标（只用来确定编号，不是操作许可）：' + JSON.stringify({
    icons: listed.map(icon => ({
      code: icon.code, name: icon.name, note: icon.note || undefined, turn: icon.turn,
      from: icon.parentId ? codes.get(icon.parentId) : undefined,
      inDraft: icon.committedIconId ? true : undefined,
    })),
    earlierNotListed: icons.length > listed.length ? icons.length - listed.length : undefined,
    referenced: refs.length ? pick(refs) : undefined,
    viewing: focus ? codes.get(focus) : undefined,
    comparing: compare.length ? pick(compare) : undefined,
  }) + '\n';
}

// 回答问题时附上相关图形。明确引用的必须带上，只是关注或对比的过大时略去。
export function sceneGraphics({ icons, refs = [], focus, compare = [] }: AiScene): string {
  const ids = new Set([...refs, ...(focus ? [focus] : []), ...compare]);
  const rows = icons.filter(icon => ids.has(icon.id) && (refs.includes(icon.id) || icon.svg.length <= 6000));
  if (!rows.length) return '';
  return '相关图标的 SVG（仅供回答时参考）：\n' + rows.map(icon => '#' + icon.code + ' ' + icon.name + '：' + icon.svg).join('\n') + '\n';
}
