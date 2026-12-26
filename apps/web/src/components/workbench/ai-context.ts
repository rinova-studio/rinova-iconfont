import { reactive } from 'vue';
import { background, canvasPrompt, conversationPrompt, estimateMessage, modelHistory,
  type AiChatMessage, type AiMemory, type AiUsage, type AiChoice, type AiRegionSelection, type AiView } from '@rinova/shared';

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
  const messages = modelHistory(recentMessages(history, snapshot))!;
  const mode = canvas ? canvas.selection ? 'region' : 'canvas' : 'create';
  const prompt = canvas ? canvasPrompt(canvas.svg, '', canvas.selection) : conversationPrompt('');
  const conversation = messages.reduce((sum, m) => sum + estimateMessage(m.content),
    estimateMessage(background(snapshot.memory, canvas?.view) + prompt));
  return { instructions: tokens?.[mode], conversation };
}

export function contextMeter(estimate?: ReturnType<typeof estimateContext>, total?: number) {
  const instructions = estimate?.instructions;
  const conversation = estimate?.conversation;
  const used = instructions != null && conversation != null ? instructions + conversation : undefined;
  const remaining = total && used != null ? Math.max(0, total - used) : undefined;
  const ratio = total && used != null ? used / total : undefined;
  const tone = ratio == null ? 'unknown' : ratio >= .9 ? 'warning' : ratio >= .7 ? 'yellow' : 'normal';
  return { instructions, conversation, total, used, remaining, ratio, tone };
}

export function tokenLabel(value?: number) {
  if (value == null) return '未知';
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

export function usageLabel(ratio?: number) {
  if (ratio == null) return '占比未知';
  if (ratio > 0 && ratio < .01) return '已用不足 1%';
  return '约 ' + Math.round(100 * ratio) + '% 已用';
}

// 缓存占比的分母为同一次调用的输入总数，不能用上下文窗口或估算值。
export function cacheLabel(usage?: Pick<AiUsage, 'cacheRead' | 'noCache' | 'cacheWrite'>, input?: number) {
  const hit = usage?.cacheRead;
  const rate = input && hit != null && hit <= input
    ? (100 * hit / input).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%' : '未知';
  return '缓存命中 ' + (hit ?? '未知') + ' · 未命中（不含写入）' + (usage?.noCache ?? '未知') +
    ' · 写入 ' + (usage?.cacheWrite ?? '未知') + ' · 输入命中率 ' + rate;
}
