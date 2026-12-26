import { reactive } from 'vue';
import { background, canvasPrompt, conversationHistory, conversationPrompt, estimateMessage, sceneText,
  type AiChatMessage, type AiConversationMessage, type AiMemory, type AiScene, type AiUsage, type AiChoice,
  type AiRegionSelection, type AiView } from '@rinova/shared';

export interface ConversationContext {
  memory: AiMemory;
}

// 以实际批次或画布对象隔离。同批分支只继承创建时的上下文快照。
export function contextStore() {
  const byOwner = new WeakMap<object, ConversationContext>();
  return (owner: object, base?: ConversationContext): ConversationContext => {
    let state = byOwner.get(owner);
    if (!state) {
      state = reactive({ ...base, memory: base?.memory ?? { through: 0, pins: [] } });
      byOwner.set(owner, state);
    }
    return state;
  };
}

export function recentMessages(history: AiChatMessage[], ctx: ConversationContext) {
  const offset = ctx.memory.through * 2;
  const gap = history.length - offset - 16;
  if (gap > 0) {
    // 恢复中断的会话、刚建立的新分支可能已经超过接口窗口，保留滑出的用户原话。
    const pins = [...ctx.memory.pins];
    for (let i = offset; i < offset + gap; i += 2) {
      pins.push({ turn: i / 2 + 1, text: history[i]!.content });
    }
    ctx.memory = { ...ctx.memory, through: (offset + gap) / 2, limited: true,
      pins: pins.length > 12 ? [pins[0]!, ...pins.slice(-11)] : pins };
  }
  return history.slice(ctx.memory.through * 2);
}

export function estimateContext(history: AiChatMessage[], memory: AiMemory, tokens?: AiChoice['instructionTokens'],
  canvas?: { svg: string; view: AiView; selection?: AiRegionSelection }) {
  // 在副本上模拟发送时的滑窗，不提前推进会话的摘要范围。
  const snapshot = { memory };
  const messages = recentMessages(history, snapshot);
  const mode = canvas ? canvas.selection ? 'region' : 'canvas' : 'create';
  const prompt = canvas ? canvasPrompt(canvas.svg, '', canvas.selection) : conversationPrompt('');
  const conversation = messages.reduce((sum, m) => sum + estimateMessage(m.content),
    estimateMessage(background(snapshot.memory, canvas?.view) + prompt));
  return { instructions: tokens?.[mode], conversation };
}

// 对话模式由服务端读取历史并附上图标清单。这里按同一规则估算，turns 为尚未整理的轮数。
export function estimateTimeline(messages: readonly AiConversationMessage[], memory: AiMemory, scene: AiScene,
  tokens?: AiChoice['instructionTokens']) {
  const history = conversationHistory(messages, scene.icons, { after: memory.through });
  const conversation = history.reduce((sum, m) => sum + estimateMessage(m.content),
    estimateMessage(background(memory) + sceneText(scene) + conversationPrompt('')));
  return { instructions: tokens?.[scene.icons.length ? 'timeline' : 'create'], conversation, turns: history.length / 2 };
}

// 总量不明时只给估算，不预警也不判断超出。预留与已用合起来放不下时，服务端同样会在发送前拦截。
export function contextMeter(estimate?: { instructions?: number; conversation: number }, total?: number, reserve?: number) {
  const instructions = estimate?.instructions;
  const conversation = estimate?.conversation;
  const used = instructions != null && conversation != null ? instructions + conversation : undefined;
  const need = used != null ? used + (reserve ?? 0) : undefined;
  const remaining = total && need != null ? total - need : undefined;
  const ratio = total && used != null ? used / total : undefined;
  const load = total && need != null ? need / total : undefined;
  const tone = ratio == null || load == null ? 'unknown' as const : load > 1 ? 'overflow' as const
    : ratio >= .9 || load >= .92 ? 'warning' as const : 'normal' as const;
  return { instructions, conversation, reserve, total, used, need, remaining, ratio, load, tone };
}
export type ContextMeter = ReturnType<typeof contextMeter>;

// 标尺各段宽度，单位为百分比。很小但不为零的部分也要看得见，超出时整体压缩，右端留给超出段。
export function meterSegments(m: ContextMeter) {
  if (!m.total || m.need == null) return [];
  const room = m.tone === 'overflow' ? 94 : 100;
  const scale = room / Math.max(m.total, m.need);
  const width = (value: number | undefined, min: number) => value ? Math.max(min, value * scale) : 0;
  const parts = [
    { key: 'instructions', width: width(m.instructions, 1.2) },
    { key: 'conversation', width: width(m.conversation, .8) },
    { key: 'reserve', width: width(m.reserve, 0) },
  ];
  const sum = parts.reduce((n, part) => n + part.width, 0);
  if (sum > room) for (const part of parts) part.width *= room / sum;
  const rest = Math.max(0, 100 - Math.min(sum, room));
  return [...parts, { key: 'free', width: rest }].filter(part => part.width > 0);
}

export function tokenLabel(value?: number): string {
  if (value == null) return '未知';
  if (value < 0) return '-' + tokenLabel(-value);
  if (value < 1000) return String(value);
  if (value < 1_000_000) return Number((value / 1000).toFixed(1)) + 'K';
  return Number((value / 1_000_000).toFixed(1)) + 'M';
}

export function remainingLabel(remaining?: number, total?: number) {
  const label = tokenLabel(remaining);
  if (remaining != null && total != null && remaining < total && label === tokenLabel(total)) {
    return label + ' − ' + tokenLabel(total - remaining);
  }
  return label;
}

export function percentLabel(ratio?: number) {
  if (ratio == null) return '未知';
  if (ratio > 0 && ratio < .01) return '<1%';
  return Math.round(100 * ratio) + '%';
}

// 缓存占比的分母为同一次调用的输入总数，不能用上下文窗口或估算值。
export function cacheLabel(usage?: Pick<AiUsage, 'cacheRead' | 'noCache' | 'cacheWrite'>, input?: number) {
  const hit = usage?.cacheRead;
  const rate = input && hit != null && hit <= input
    ? (100 * hit / input).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%' : '未知';
  return '缓存命中 ' + (hit ?? '未知') + ' · 未命中（不含写入）' + (usage?.noCache ?? '未知') +
    ' · 写入 ' + (usage?.cacheWrite ?? '未知') + ' · 输入命中率 ' + rate;
}
