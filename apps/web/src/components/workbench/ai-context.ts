import { reactive } from 'vue';
import type { AiChatMessage, AiMemory, AiUsage } from '@rinova/shared';

export interface ConversationContext {
  memory: AiMemory;
  usage?: AiUsage;
  modelKey?: string;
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

export function contextMeter(usage?: AiUsage, capacity?: number) {
  const total = usage?.capacity ?? capacity;
  const used = usage?.input ?? usage?.estimatedInput;
  const reserve = usage?.reserve;
  const remaining = total != null && used != null && reserve != null ? Math.max(0, total - used - reserve) : undefined;
  const ratio = total && used != null ? Math.min(1, used / total) : undefined;
  return { total, used, reserve, remaining, ratio, measured: usage?.input != null };
}

// 缓存占比的分母为同一次调用的输入总数，不能用上下文窗口或估算值。
export function cacheLabel(usage?: Pick<AiUsage, 'cacheRead' | 'noCache' | 'cacheWrite'>, input?: number) {
  const hit = usage?.cacheRead;
  const rate = input && hit != null && hit <= input
    ? (100 * hit / input).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%' : '未知';
  return '缓存命中 ' + (hit ?? '未知') + ' · 未命中（不含写入）' + (usage?.noCache ?? '未知') +
    ' · 写入 ' + (usage?.cacheWrite ?? '未知') + ' · 输入命中率 ' + rate;
}
