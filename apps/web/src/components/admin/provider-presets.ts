import type { AiProviderCatalogEntry, AiServiceMode, AiProvider } from '@rinova/shared';

export type ProviderFilterScope = 'all' | 'supported' | 'unsupported';

export interface InterfaceKindOption {
  value: `${AiServiceMode}:${AiProvider}`;
  label: string;
  placeholder: string;
  local: boolean;
}

export const PROVIDER_INTERFACE_KINDS: readonly InterfaceKindOption[] = [
  {
    value: 'cloud:openai-compatible',
    label: 'OpenAI 兼容（云端）',
    placeholder: 'https://api.example.com/v1',
    local: false,
  },
  {
    value: 'cloud:openai',
    label: 'OpenAI 官方协议',
    placeholder: 'https://api.openai.com/v1',
    local: false,
  },
  {
    value: 'cloud:anthropic',
    label: 'Anthropic (Claude)',
    placeholder: 'https://api.anthropic.com',
    local: false,
  },
  {
    value: 'custom:openai-compatible',
    label: '自定义兼容接口',
    placeholder: 'https://gateway.internal.example/v1',
    local: false,
  },
  {
    value: 'local:openai-compatible',
    label: '本地免密（OpenAI 兼容 / vLLM / LM Studio）',
    placeholder: 'http://127.0.0.1:1234/v1',
    local: true,
  },
  {
    value: 'local:ollama',
    label: '本地免密（Ollama）',
    placeholder: 'http://127.0.0.1:11434',
    local: true,
  },
] as const;

export function filterProviderPresets(
  catalog: readonly AiProviderCatalogEntry[],
  query: string,
  scope: ProviderFilterScope = 'all',
): AiProviderCatalogEntry[] {
  const normalized = query.trim().toLowerCase();
  return catalog.filter((entry) => {
    if (scope === 'supported' && !entry.supported) return false;
    if (scope === 'unsupported' && entry.supported) return false;
    if (!normalized) return true;
    const haystack = [
      entry.label,
      entry.id,
      entry.keywords ?? '',
      entry.baseUrl ?? '',
      entry.subtitle,
      entry.npm ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function resolveUniqueProviderName(baseLabel: string, existingNames: readonly string[]): string {
  const trimmed = baseLabel.trim();
  if (!trimmed) return '';
  const used = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  let candidate = trimmed;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    candidate = `${trimmed} ${n}`;
  }
  return candidate;
}

export function isPresetBaseUrlModified(
  entry: AiProviderCatalogEntry | undefined,
  baseUrl: string,
): boolean {
  if (!entry?.supported || !entry.baseUrl) return false;
  return baseUrl.trim() !== entry.baseUrl;
}

export function getInterfaceKindOption(mode: AiServiceMode, provider: AiProvider): InterfaceKindOption {
  const composite = `${mode}:${provider}`;
  return (
    PROVIDER_INTERFACE_KINDS.find((item) => item.value === composite) ?? PROVIDER_INTERFACE_KINDS[0]!
  );
}

export function isValidHttpBaseUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      ['http:', 'https:'].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash
    );
  } catch {
    return false;
  }
}

export function canSubmitPresetProvider(
  entry: AiProviderCatalogEntry | undefined,
  baseUrl: string,
  apiKey: string,
): boolean {
  if (!entry?.supported) return false;
  if (!baseUrl.trim()) return false;
  if (entry.requiresApiKey !== false && !apiKey.trim()) return false;
  return true;
}

export function validatePresetProviderSubmission(
  entry: AiProviderCatalogEntry | undefined,
  baseUrl: string,
  apiKey: string,
): string {
  if (!entry) return '请先选择一家映射服务商';
  if (!entry.supported) return entry.unsupportedReason ?? '该服务商当前暂不支持';
  const trimmedUrl = baseUrl.trim();
  if (!trimmedUrl) return '请填写 Base URL';
  if (!/^https?:\/\//i.test(trimmedUrl)) return 'Base URL 必须以 http:// 或 https:// 开头';
  if (!isValidHttpBaseUrl(trimmedUrl)) return 'Base URL 仅支持 HTTP(S)，不能包含凭据、查询参数或锚点';
  if (entry.requiresApiKey !== false && !apiKey.trim()) return '请填写 API 密钥';
  return '';
}
