import {
  AI_PROMPT_MAX, iconMention, parseIconMentions,
  type AiConversationIcon, type AiConversationMessage, type AiGenerationError, type AiMessageBlock,
} from '@rinova/shared';
import { generationErrors, type TurnBlock } from '../../api/ai';

const kinds: Record<AiConversationIcon['kind'], string> = {
  original: '原图', derived: '衍生', refined: '局部精修', tuned: '手调',
};
export function variantLabel(icon: Pick<AiConversationIcon, 'kind' | 'note'>): string {
  return icon.note || kinds[icon.kind];
}

export interface BranchNode {
  icon: AiConversationIcon;
  side: 'from' | 'self' | 'to';
  // 去向可以逐层再分，来源只有一条线，不缩进。
  depth: number;
}
// 一张图标的全部来源和去向。来源从最早的原图排到直接来源，去向包括由它得到的每一层。同一来源的其他图标两边都不算。
export function branch(icons: readonly AiConversationIcon[], id: string): BranchNode[] {
  const nodes: BranchNode[] = [];
  const seen = new Set<AiConversationIcon>();
  const find = (key: string | null) => icons.find(icon => icon.id === key && !seen.has(icon));
  for (let icon = find(id); icon; icon = find(icon.parentId)) {
    seen.add(icon);
    nodes.unshift({ icon, side: nodes.length ? 'from' : 'self', depth: 0 });
  }
  const spread = (parentId: string, depth: number) => {
    for (const icon of icons) {
      if (icon.parentId !== parentId || seen.has(icon)) continue;
      seen.add(icon);
      nodes.push({ icon, side: 'to', depth });
      spread(icon.id, depth + 1);
    }
  };
  if (nodes.length) spread(id, 0);
  return nodes;
}

// 手调副本不占本轮名额，与服务端补缺的口径一致。
export function drawState(message: AiConversationMessage, icons: readonly AiConversationIcon[]) {
  if (!message.target) return;
  const made = icons.filter(icon => icon.messageId === message.id && icon.kind !== 'tuned').length;
  return { target: message.target, made, missing: Math.max(0, message.target - made), rejected: message.rejected ?? 0 };
}

export function failureText(message: Pick<AiConversationMessage, 'error'>): string {
  const { error } = message;
  return error && Object.hasOwn(generationErrors, error) ? generationErrors[error as AiGenerationError] : '这一轮没有完成，请重试。';
}

// 出图时模型只返回图形。气泡里的话按实际结果写，不替模型编造设计理由。
export function drawNote(message: AiConversationMessage, icons: readonly AiConversationIcon[], refining = false): string {
  const draw = drawState(message, icons);
  if (!draw) return '';
  const source = icons.find(icon => icon.id === message.sourceId);
  const from = source ? '#' + source.code : '';
  if (message.status === 'running') {
    if (refining) return `正在精修 ${from} 框选的部分，原图保留。`;
    const rest = draw.made ? `还差 ${draw.missing} 个，` : `一共 ${draw.target} 个，`;
    return source ? `正在基于 ${from} 画新版本，${rest}原图保留。` : `正在按要求画图标，${rest}画好一个显示一个。`;
  }
  if (!draw.missing) {
    if (refining) return `已改好 ${from} 框选的部分，原图保留。`;
    return source ? `基于 ${from} 画好了 ${draw.made} 个新版本，原图保留。` : `画好了 ${draw.made} 个。`;
  }
  const stopped = message.status === 'stopped' ? '已停止，' : '';
  return draw.made ? `${stopped}画好的 ${draw.made} 个已保留，还差 ${draw.missing} 个。`
    : `${stopped}这一轮还没有画好的图标。`;
}

// 完成前后使用同一组编号，用户手动展开的记录不会因为写入结果而收起。
export function turnBlocks(message: Pick<AiConversationMessage, 'id' | 'blocks'>, live: readonly TurnBlock[] = []): TurnBlock[] {
  const saved = (message.blocks ?? []).filter(block => block.type === 'process' || block.text.trim());
  return [...saved, ...live].map((block, index) => ({ ...block, id: message.id + '-' + index }) as TurnBlock);
}
export function savedBlocks(blocks: readonly TurnBlock[]): AiMessageBlock[] {
  return blocks.map(block => block.type === 'text' ? { type: 'text', text: block.text } : { type: 'process', process: block.process });
}

// 按编号找到引用的图标。找不到的也保留，由界面标明。
export function mentionRefs(text: string, icons: readonly AiConversationIcon[]) {
  return parseIconMentions(text).map(({ code, name }) => {
    const icon = icons.find(item => item.code === code);
    return { code, name: icon?.name ?? name, iconId: icon?.id ?? null };
  });
}

export type TextPart =
  | { type: 'text'; text: string }
  // text 是原文，名称以记下的为准。
  | { type: 'mention'; text: string; name: string; code: string; iconId: string | null };
// 引用只认发送时记下的编号，之后改名或切换关注都不影响旧消息。
export function textParts(text: string, refs: AiConversationMessage['refs'] = []): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const mention of parseIconMentions(text)) {
    const ref = refs.find(item => item.code === mention.code);
    if (!ref) continue;
    if (mention.index > at) parts.push({ type: 'text', text: text.slice(at, mention.index) });
    parts.push({ type: 'mention', text: mention.text, ...ref });
    at = mention.index + mention.text.length;
  }
  if (at < text.length) parts.push({ type: 'text', text: text.slice(at) });
  return parts;
}

const trigger = /@([^\s@]*)$/;
const mentionKey = (icon: AiConversationIcon) => iconMention(icon).slice(1).toLowerCase();

// 光标正停在一个写完整的引用后面时不再弹出，回车可以直接发送。
export function mentionQuery(text: string, caret: number, icons: readonly AiConversationIcon[]): string | undefined {
  const query = trigger.exec(text.slice(0, caret))?.[1];
  if (query === undefined || icons.some(icon => mentionKey(icon) === query.toLowerCase())) return;
  return query;
}

// 可按编号、名称、变体、主题、轮次，以及「手调」「早期」等状态检索。编号完全一致的排在最前，其余从新到旧。
export function searchIcons(icons: readonly AiConversationIcon[], query: string, through = 0): AiConversationIcon[] {
  const word = query.toLowerCase();
  const code = word.replace(/^#/, '');
  const found = icons.filter(icon => !word || [
    '#' + icon.code, icon.name, icon.note, icon.topic, icon.slug, kinds[icon.kind], '第' + icon.turn + '轮',
    icon.turn <= through ? '早期' : '', mentionKey(icon),
  ].some(value => value.toLowerCase().includes(word)));
  const exact = (icon: AiConversationIcon) => Number(icon.code.toLowerCase() === code);
  return found.reverse().sort((a, b) => exact(b) - exact(a));
}

// 放不下时原样返回，由输入栏提示，不截断用户的话。
export function insertMention(text: string, caret: number, icon: Pick<AiConversationIcon, 'name' | 'code'>) {
  const before = text.slice(0, caret).replace(trigger, '');
  const head = before + iconMention(icon) + ' ';
  const next = head + text.slice(caret).replace(/^ /, '');
  return next.length > AI_PROMPT_MAX ? { text, caret } : { text: next, caret: head.length };
}
export function appendMention(text: string, icon: Pick<AiConversationIcon, 'name' | 'code'>): string {
  const next = text + (text && !/\s$/.test(text) ? ' ' : '') + iconMention(icon) + ' ';
  return next.length > AI_PROMPT_MAX ? text : next;
}
