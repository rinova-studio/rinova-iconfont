import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AI_PROVIDER_CATALOG, AI_PROVIDER_CATALOG_META } from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import {
  PROVIDER_INTERFACE_KINDS,
  canSubmitPresetProvider,
  filterProviderPresets,
  getInterfaceKindOption,
  isPresetBaseUrlModified,
  isValidHttpBaseUrl,
  resolveUniqueProviderName,
  validatePresetProviderSubmission,
} from '@src/web/components/admin/provider-presets';

const logosDir = fileURLToPath(
  new URL('../../../../../../apps/web/public/provider-logos', import.meta.url),
);
const panelSource = readFileSync(
  new URL('../../../../../../apps/web/src/components/admin/AdminAiConfigPanel.vue', import.meta.url),
  'utf8',
);

describe('models.dev 完整服务商目录与离线 Logo 资产', () => {
  it('包含全部服务商、区分兼容与暂不支持，且全部本地 Logo SVG 均存在且安全', () => {
    expect(AI_PROVIDER_CATALOG.length).toBe(AI_PROVIDER_CATALOG_META.totalCount);
    const ids = new Set(AI_PROVIDER_CATALOG.map((entry) => entry.id));
    expect(ids.size).toBe(AI_PROVIDER_CATALOG.length);

    const supported = AI_PROVIDER_CATALOG.filter((entry) => entry.supported);
    const unsupported = AI_PROVIDER_CATALOG.filter((entry) => !entry.supported);
    expect(supported.length).toBe(AI_PROVIDER_CATALOG_META.supportedCount);
    expect(unsupported.length).toBe(AI_PROVIDER_CATALOG_META.unsupportedCount);
    expect(supported.length).toBeGreaterThan(200);
    expect(unsupported.length).toBeGreaterThan(10);

    const checkedLogos = new Set<string>();
    for (const entry of AI_PROVIDER_CATALOG) {
      expect(entry.logo).toBeTruthy();
      const logoFile = `${logosDir}/${entry.logo}.svg`;
      if (!checkedLogos.has(logoFile)) {
        checkedLogos.add(logoFile);
        expect(existsSync(logoFile)).toBe(true);
        const svg = readFileSync(logoFile, 'utf8');
        expect(svg.startsWith('<svg')).toBe(true);
        expect(svg).not.toMatch(/<script\b|\bon[a-z]+\s*=/i);
      }
    }
  });
});

describe('服务商目录筛选与名称去重', () => {
  it('支持全部、可用、暂不支持三档筛选与中英文关键词、ID、域名检索', () => {
    expect(filterProviderPresets(AI_PROVIDER_CATALOG, '', 'all').length).toBe(
      AI_PROVIDER_CATALOG_META.totalCount,
    );
    expect(filterProviderPresets(AI_PROVIDER_CATALOG, '', 'supported').length).toBe(
      AI_PROVIDER_CATALOG_META.supportedCount,
    );
    expect(filterProviderPresets(AI_PROVIDER_CATALOG, '', 'unsupported').length).toBe(
      AI_PROVIDER_CATALOG_META.unsupportedCount,
    );

    const qwenMatches = filterProviderPresets(AI_PROVIDER_CATALOG, '通义千问', 'all');
    expect(qwenMatches.some((item) => item.id === 'alibaba-cn')).toBe(true);

    const bedrockMatches = filterProviderPresets(AI_PROVIDER_CATALOG, 'bedrock', 'unsupported');
    expect(bedrockMatches.some((item) => item.id === 'amazon-bedrock' && !item.supported)).toBe(
      true,
    );

    const domainMatches = filterProviderPresets(AI_PROVIDER_CATALOG, 'openrouter.ai', 'supported');
    expect(domainMatches.map((item) => item.id)).toContain('openrouter');
  });

  it('重名服务商不区分大小写自动递增编号', () => {
    expect(resolveUniqueProviderName('OpenAI', ['DeepSeek'])).toBe('OpenAI');
    expect(resolveUniqueProviderName('OpenAI', ['openai'])).toBe('OpenAI 2');
    expect(resolveUniqueProviderName('OpenAI', ['OpenAI', 'openai 2'])).toBe('OpenAI 3');
  });
});

describe('预设 Base URL 编辑、恢复默认与提交校验', () => {
  const deepseek = AI_PROVIDER_CATALOG.find((item) => item.id === 'deepseek')!;
  const lmstudio = AI_PROVIDER_CATALOG.find((item) => item.id === 'lmstudio')!;
  const bedrock = AI_PROVIDER_CATALOG.find((item) => item.id === 'amazon-bedrock')!;

  it('准确判断 Base URL 是否偏离默认值', () => {
    expect(isPresetBaseUrlModified(deepseek, deepseek.baseUrl!)).toBe(false);
    expect(isPresetBaseUrlModified(deepseek, `  ${deepseek.baseUrl!}  `)).toBe(false);
    expect(isPresetBaseUrlModified(deepseek, 'https://proxy.example.com/deepseek/v1')).toBe(true);
    expect(isPresetBaseUrlModified(bedrock, 'https://example.com')).toBe(false);
  });

  it('云端预设需密钥与合法 HTTP(S) 地址，本地预设允许免密，暂不支持项禁止提交', () => {
    expect(canSubmitPresetProvider(deepseek, deepseek.baseUrl!, '')).toBe(false);
    expect(canSubmitPresetProvider(deepseek, deepseek.baseUrl!, 'sk-test')).toBe(true);
    expect(canSubmitPresetProvider(deepseek, 'https://proxy.corp/v1', 'sk-test')).toBe(true);
    expect(canSubmitPresetProvider(lmstudio, lmstudio.baseUrl!, '')).toBe(true);
    expect(canSubmitPresetProvider(bedrock, 'https://example.com', 'sk-test')).toBe(false);

    expect(validatePresetProviderSubmission(deepseek, 'ftp://bad.host', 'sk-test')).toContain(
      'http://',
    );
    expect(
      validatePresetProviderSubmission(deepseek, 'https://api.deepseek.com/v1?a=1', 'sk-test'),
    ).toContain('查询参数');
    expect(validatePresetProviderSubmission(deepseek, deepseek.baseUrl!, '  ')).toContain('API 密钥');
    expect(validatePresetProviderSubmission(deepseek, 'https://proxy.corp/v1', 'sk-test')).toBe('');
    expect(validatePresetProviderSubmission(lmstudio, lmstudio.baseUrl!, '')).toBe('');
    expect(validatePresetProviderSubmission(bedrock, 'https://example.com', 'sk-test')).toContain(
      '暂不支持',
    );
  });

  it('保留自定义页签 6 项接口类型与 URL 合法性校验', () => {
    expect(PROVIDER_INTERFACE_KINDS).toHaveLength(6);
    expect(getInterfaceKindOption('local', 'ollama').local).toBe(true);
    expect(getInterfaceKindOption('cloud', 'anthropic').label).toBe('Anthropic (Claude)');
    expect(isValidHttpBaseUrl('https://api.openai.com/v1')).toBe(true);
    expect(isValidHttpBaseUrl('http://127.0.0.1:11434')).toBe(true);
    expect(isValidHttpBaseUrl('https://user:pass@api.example.com/v1')).toBe(false);
  });
});

describe('AdminAiConfigPanel 方案 A 结构与模型流程保留检查', () => {
  it('按方案 A 落地底线页签、Logo、可编辑地址、恢复默认、自定义快捷填充并保留添加模型流程', () => {
    expect(panelSource).toContain('#subhead');
    expect(panelSource).toContain('class="ledger-tabs"');
    expect(panelSource).toContain('AiProviderLogo');
    expect(panelSource).toContain('data-testid="ai-provider-search-input"');
    expect(panelSource).toContain('data-testid="ai-preset-base-url-input"');
    expect(panelSource).toContain('data-testid="ai-preset-url-reset"');
    expect(panelSource).toContain('data-testid="ai-preset-url-modified"');
    expect(panelSource).toContain('data-testid="ai-quick-ollama"');
    expect(panelSource).toContain('data-testid="ai-quick-lmstudio"');
    expect(panelSource).toContain('暂不支持');
    // 保留现有添加模型流程与组合框
    expect(panelSource).toContain('data-testid="ai-fetch-models-btn"');
    expect(panelSource).toContain('id="ai-model-id"');
    // 不残留旧版 provider-tabs/provider-grid 圆角
    expect(panelSource).not.toContain('.provider-tabs');
    expect(panelSource).not.toContain('.provider-grid');
  });
});
