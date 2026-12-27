// 从 Models.dev 目录同步全部服务商预设与离线 SVG Logo（支持离线输入，运行期零外网依赖）。
// 用法：node scripts/sync-ai-presets.mjs [path/to/models-dev-api.json] [path/to/logos-dir]
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const catalogOutPath = path.join(repoRoot, 'packages/shared/src/ai-provider-catalog.ts');
const logosOutDir = path.join(repoRoot, 'apps/web/public/provider-logos');

const inputJson = process.argv[2];
const inputLogosDir = process.argv[3];

const FEATURED_ORDER = [
  'deepseek',
  'openai',
  'anthropic',
  'moonshotai-cn',
  'siliconflow-cn',
  'openrouter',
  'alibaba-cn',
  'zhipuai',
  'volcengine',
  'minimax-cn',
  'google',
  'xai',
  'groq',
  'mistral',
  'ollama-cloud',
  'lmstudio',
  'nvidia',
  'fireworks-ai',
  'huggingface',
  'moonshotai',
  'siliconflow',
  'alibaba',
  'minimax',
  'stepfun',
  'xiaomi',
];

const FEATURED_RANK = new Map(FEATURED_ORDER.map((id, index) => [id, index]));

// 已验证的标准兼容地址或中文显示优化（不限制目录数量，仅补充 models.dev 缺失默认地址或中文别名）
const OVERRIDES = {
  deepseek: {
    label: 'DeepSeek',
    subtitle: 'OpenAI 兼容 · 官方直连',
    keywords: '深度求索',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
  },
  openai: {
    label: 'OpenAI',
    subtitle: 'OpenAI 官方协议',
    keywords: 'ChatGPT GPT',
    mode: 'cloud',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    subtitle: 'Messages 官方协议',
    keywords: 'Claude',
    mode: 'cloud',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
  },
  'moonshotai-cn': {
    label: 'Moonshot (Kimi 中国)',
    subtitle: '中国站 · OpenAI 兼容',
    keywords: '月之暗面 Kimi',
  },
  moonshotai: {
    label: 'Moonshot AI (国际)',
    subtitle: '国际站 · OpenAI 兼容',
    keywords: '月之暗面 Kimi',
  },
  'siliconflow-cn': {
    label: '硅基流动 (中国)',
    subtitle: '中国站 · OpenAI 兼容',
    keywords: 'SiliconFlow',
  },
  siliconflow: {
    label: '硅基流动 (国际)',
    subtitle: '国际站 · OpenAI 兼容',
    keywords: 'SiliconFlow',
  },
  openrouter: {
    label: 'OpenRouter',
    subtitle: '多模型路由 · OpenAI 兼容',
    keywords: '路由 聚合',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
  },
  'alibaba-cn': {
    label: '阿里云百炼 (中国)',
    subtitle: '中国站 · OpenAI 兼容',
    keywords: 'Alibaba DashScope 通义千问 Qwen',
  },
  alibaba: {
    label: 'Alibaba (国际)',
    subtitle: '国际站 · OpenAI 兼容',
    keywords: 'DashScope 通义千问 Qwen',
  },
  zhipuai: {
    label: '智谱 AI (BigModel)',
    subtitle: '中国站 · OpenAI 兼容',
    keywords: 'Zhipu GLM',
  },
  'zhipuai-coding-plan': {
    label: '智谱 AI Coding Plan',
    subtitle: '中国站 · OpenAI 兼容',
    keywords: 'Zhipu GLM',
  },
  volcengine: {
    label: '火山引擎方舟 (豆包)',
    subtitle: '中国站 · OpenAI 兼容',
    keywords: 'Volcengine Ark Doubao 字节',
  },
  'minimax-cn': {
    label: 'MiniMax (中国)',
    subtitle: '中国站 · Anthropic 协议',
    keywords: '海螺',
  },
  minimax: {
    label: 'MiniMax (国际)',
    subtitle: '国际站 · Anthropic 协议',
    keywords: '海螺',
  },
  google: {
    label: 'Google (Gemini)',
    subtitle: 'OpenAI 兼容端点',
    keywords: 'Gemini 谷歌',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  xai: {
    label: 'xAI (Grok)',
    subtitle: 'OpenAI 兼容端点',
    keywords: 'SpaceXSI Grok',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1',
  },
  groq: {
    label: 'Groq',
    subtitle: 'OpenAI 兼容端点',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
  },
  mistral: {
    label: 'Mistral AI',
    subtitle: 'OpenAI 兼容端点',
    mode: 'cloud',
    provider: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1',
  },
  lmstudio: {
    label: 'LM Studio',
    subtitle: '本地免密 · OpenAI 兼容',
    keywords: '本地 local',
  },
  'ollama-cloud': {
    label: 'Ollama Cloud',
    subtitle: '云端 · OpenAI 兼容',
    keywords: 'Ollama',
  },
  stepfun: {
    label: '阶跃星辰 (中国)',
    subtitle: '中国站 · OpenAI 兼容',
    keywords: 'StepFun',
  },
  xiaomi: {
    label: '小米 MiMo',
    subtitle: 'OpenAI 兼容（云端）',
    keywords: 'Xiaomi MiMo',
  },
};

function sanitizeSvg(raw) {
  const cleaned = raw
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
  if (!cleaned.startsWith('<svg') || !cleaned.endsWith('</svg>')) return null;
  if (/<script\b/i.test(cleaned) || /\bon[a-z]+\s*=/i.test(cleaned)) return null;
  return cleaned;
}

function isLocalHostname(hostname) {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
}

function classifyProvider(entry) {
  const override = OVERRIDES[entry.id] ?? {};
  const label = override.label ?? (typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : entry.id);
  const npm = typeof entry.npm === 'string' ? entry.npm : undefined;
  const rawApi = override.baseUrl ?? (typeof entry.api === 'string' ? entry.api.trim() : undefined);

  let provider = override.provider;
  if (!provider) {
    if (npm === '@ai-sdk/openai') provider = 'openai';
    else if (npm === '@ai-sdk/anthropic') provider = 'anthropic';
    else if (npm === '@ai-sdk/openai-compatible') provider = 'openai-compatible';
  }

  if (!provider) {
    return {
      id: entry.id,
      label,
      ...(override.keywords ? { keywords: override.keywords } : {}),
      ...(npm ? { npm } : {}),
      supported: false,
      unsupportedReason: npm ? `暂不支持该专用协议（${npm}），如服务商提供兼容网关可切换「自定义」配置` : '暂不支持该服务商协议',
      subtitle: '专用协议 · 暂不支持',
    };
  }

  if (!rawApi || rawApi.includes('${')) {
    return {
      id: entry.id,
      label,
      ...(override.keywords ? { keywords: override.keywords } : {}),
      ...(npm ? { npm } : {}),
      supported: false,
      unsupportedReason: rawApi?.includes('${')
        ? '默认地址含账户或租户变量，暂不支持直选，请切换「自定义」填写真实地址'
        : '目录未提供固定接口地址，暂不支持直选，请切换「自定义」填写',
      subtitle: rawApi?.includes('${') ? '需租户地址 · 暂不支持' : '无固定地址 · 暂不支持',
    };
  }

  let parsed;
  try {
    parsed = new URL(rawApi);
  } catch {
    return {
      id: entry.id,
      label,
      ...(override.keywords ? { keywords: override.keywords } : {}),
      ...(npm ? { npm } : {}),
      supported: false,
      unsupportedReason: '默认地址格式无效，暂不支持直选',
      subtitle: '地址无效 · 暂不支持',
    };
  }

  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return {
      id: entry.id,
      label,
      ...(override.keywords ? { keywords: override.keywords } : {}),
      ...(npm ? { npm } : {}),
      supported: false,
      unsupportedReason: '默认地址包含不支持的参数或凭据，请切换「自定义」配置',
      subtitle: '地址受限 · 暂不支持',
    };
  }

  const baseUrl = parsed.href.replace(/\/+$/, '');
  const isLocal = override.mode === 'local' || (parsed.protocol === 'http:' && isLocalHostname(parsed.hostname));
  const mode = override.mode ?? (isLocal ? 'local' : 'cloud');
  const requiresApiKey = !isLocal;
  const subtitle =
    override.subtitle ??
    (mode === 'local'
      ? '本地免密 · OpenAI 兼容'
      : provider === 'openai'
        ? 'OpenAI 官方协议'
        : provider === 'anthropic'
          ? 'Anthropic Messages 协议'
          : 'OpenAI 兼容（云端）');

  return {
    id: entry.id,
    label,
    ...(override.keywords ? { keywords: override.keywords } : {}),
    ...(npm ? { npm } : {}),
    supported: true,
    mode,
    provider,
    baseUrl,
    requiresApiKey,
    subtitle,
    ...(FEATURED_RANK.has(entry.id) ? { featured: true } : {}),
  };
}

async function loadCatalogBytes() {
  if (inputJson) return readFile(inputJson);
  const res = await fetch('https://models.dev/api.json', {
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error('Models.dev HTTP ' + res.status);
  return Buffer.from(await res.arrayBuffer());
}

async function loadLogoSvg(id) {
  if (inputLogosDir) {
    try {
      return await readFile(path.join(inputLogosDir, `${id}.svg`), 'utf8');
    } catch {
      return null;
    }
  }
  const res = await fetch(`https://models.dev/logos/${encodeURIComponent(id)}.svg`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;
  return res.text();
}

const bytes = await loadCatalogBytes();
const rawCatalog = JSON.parse(bytes.toString('utf8'));
const ids = Object.keys(rawCatalog).sort((a, b) => a.localeCompare(b));

// 1. 拉取/读取并清洗去重全部 Logo SVG
const logoByHash = new Map();
const logoKeyById = new Map();
const queue = [...ids];
await Promise.all(
  Array.from({ length: 16 }, async () => {
    while (queue.length) {
      const id = queue.shift();
      const rawSvg = await loadLogoSvg(id);
      if (!rawSvg) continue;
      const clean = sanitizeSvg(rawSvg);
      if (!clean) continue;
      const hash = createHash('sha256').update(clean).digest('hex');
      if (!logoByHash.has(hash)) {
        logoByHash.set(hash, { key: id, svg: clean, ids: [id] });
      } else {
        const group = logoByHash.get(hash);
        group.ids.push(id);
        // 选用最短或字典序最前的 ID 作为共享文件名，保持确定性
        if (id.length < group.key.length || (id.length === group.key.length && id < group.key)) {
          group.key = id;
        }
      }
    }
  }),
);

await mkdir(logosOutDir, { recursive: true });
for (const existing of await readdir(logosOutDir)) {
  if (existing.endsWith('.svg')) await rm(path.join(logosOutDir, existing));
}

let writtenLogos = 0;
for (const group of logoByHash.values()) {
  const safeKey = group.key.replace(/[^a-zA-Z0-9._-]/g, '_');
  await writeFile(path.join(logosOutDir, `${safeKey}.svg`), group.svg + '\n', 'utf8');
  writtenLogos++;
  for (const id of group.ids) logoKeyById.set(id, safeKey);
}

// 2. 分类并排序：常用兼容服务商 -> 其余兼容服务商 -> 暂不支持服务商
const entries = ids.map((id) => {
  const item = classifyProvider(rawCatalog[id]);
  const logo = logoKeyById.get(id);
  return logo ? { ...item, logo } : item;
});

entries.sort((a, b) => {
  if (a.supported !== b.supported) return a.supported ? -1 : 1;
  const ra = FEATURED_RANK.has(a.id) ? FEATURED_RANK.get(a.id) : Number.MAX_SAFE_INTEGER;
  const rb = FEATURED_RANK.has(b.id) ? FEATURED_RANK.get(b.id) : Number.MAX_SAFE_INTEGER;
  if (ra !== rb) return ra - rb;
  return a.label.localeCompare(b.label, 'en', { sensitivity: 'base' });
});

const supportedCount = entries.filter((e) => e.supported).length;
const unsupportedCount = entries.length - supportedCount;
const sha256 = createHash('sha256').update(bytes).digest('hex');

const outputTs = `// 由 scripts/sync-ai-presets.mjs 从 Models.dev（MIT 许可，见 scripts/models.dev.LICENSE）生成。
// 运行期离线只读，不向外部发请求。
import type { AiProvider, AiServiceMode } from './ai.js';

export interface AiProviderCatalogEntry {
  id: string;
  label: string;
  keywords?: string;
  logo?: string;
  npm?: string;
  supported: boolean;
  unsupportedReason?: string;
  mode?: AiServiceMode;
  provider?: AiProvider;
  baseUrl?: string;
  requiresApiKey?: boolean;
  subtitle: string;
  featured?: boolean;
}

export const AI_PROVIDER_CATALOG_META = {
  source: 'https://models.dev/api.json',
  sha256: '${sha256}',
  totalCount: ${entries.length},
  supportedCount: ${supportedCount},
  unsupportedCount: ${unsupportedCount},
} as const;

export const AI_PROVIDER_CATALOG: readonly AiProviderCatalogEntry[] = [
${entries.map((entry) => '  ' + JSON.stringify(entry) + ',').join('\n')}
];
`;

await writeFile(catalogOutPath, outputTs, 'utf8');
console.log(
  JSON.stringify(
    {
      totalCount: entries.length,
      supportedCount,
      unsupportedCount,
      uniqueLogosWritten: writtenLogos,
      logosMapped: logoKeyById.size,
      sha256,
    },
    null,
    2,
  ),
);
