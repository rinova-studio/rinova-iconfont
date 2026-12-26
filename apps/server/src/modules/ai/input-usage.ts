import type { LanguageModelV3Usage } from '@ai-sdk/provider';
import type { AiProvider } from '@rinova/shared';

type Input = LanguageModelV3Usage['inputTokens'];
function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

// 每个 SDK 调用独立。上游 usage 是分字段的累计快照，不能把多帧累加。
// 只保留计数，不保留渠道对象。区分缺失和显式 0。
export function inputUsage(provider: AiProvider) {
  let base: number | undefined;
  let read: number | undefined;
  let write: number | undefined;
  let hit: number | undefined;
  let miss: number | undefined;
  return (data: Record<string, any> | undefined, promptEval: unknown): Input => {
    let total: number | undefined;
    let noCache: number | undefined;
    if (provider === 'anthropic') {
      base = count(data?.input_tokens) ?? base;
      read = count(data?.cache_read_input_tokens) ?? read;
      write = count(data?.cache_creation_input_tokens) ?? write;
      if (base != null) total = count(base + (read ?? 0) + (write ?? 0));
      if (read != null || write != null) noCache = base;
      return { total, cacheRead: read, cacheWrite: write, noCache };
    }
    if (provider === 'ollama') {
      base = count(promptEval) ?? base;
      return { total: base, noCache, cacheRead: undefined, cacheWrite: undefined };
    }
    // OpenAI 已含缓存，DeepSeek 的命中/未命中与详情为同一批输入的不同口径。
    base = count(data?.prompt_tokens) ?? count(data?.input_tokens) ?? base;
    read = count(data?.prompt_tokens_details?.cached_tokens) ?? count(data?.input_tokens_details?.cached_tokens)
      ?? count(data?.cached_tokens) ?? read;
    write = count(data?.prompt_tokens_details?.cache_write_tokens) ?? count(data?.input_tokens_details?.cache_write_tokens)
      ?? count(data?.cache_write_tokens) ?? write;
    hit = count(data?.prompt_cache_hit_tokens) ?? hit;
    miss = count(data?.prompt_cache_miss_tokens) ?? miss;
    const cacheRead = hit ?? read;
    total = base ?? (cacheRead != null && miss != null ? count(cacheRead + miss) : undefined);
    const written = write ?? 0;
    if (total != null && ((cacheRead ?? 0) + written > total || (miss ?? 0) > total ||
      (miss != null && cacheRead != null && miss + cacheRead !== total))) {
      return { total, cacheRead: undefined, cacheWrite: undefined, noCache: undefined };
    }
    noCache = miss != null ? count(miss - written)
      : total != null && cacheRead != null ? total - cacheRead - written : undefined;
    return { total, cacheRead, cacheWrite: write, noCache };
  };
}
