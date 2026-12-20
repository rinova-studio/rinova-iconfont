<script setup lang="ts">
import {
  AI_ENDPOINT_PRESETS,
  type AiConfigSummary,
  type AiModelOption,
  type AiProvider,
  type AiServiceMode,
  type AiTestResult,
} from '@rinova/shared';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { aiApi } from '../../api/ai';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { formatDateTime } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import SvgGlyph from '../SvgGlyph.vue';

const CUSTOM_PRESET_ID = '__custom__';

const AI_PROVIDER_OPTIONS: SelectOption[] = [
  { value: 'openai', label: 'OpenAI Chat Completions' },
  { value: 'openai-compatible', label: 'OpenAI Compatible' },
  { value: 'anthropic', label: 'Anthropic Messages API' },
  { value: 'ollama', label: 'Ollama Local API' },
];

const route = useRoute();
const router = useRouter();
const toast = useToastStore();

const loading = ref(false);
const saving = ref(false);
const testing = ref(false);
const toggling = ref(false);
const fetchingModels = ref(false);

const config = ref<AiConfigSummary | null>(null);
const lastTest = ref<AiTestResult | null>(null);
const lastTestElapsedMs = ref<number | null>(null);
const errorMsg = ref('');

const fetchedModels = ref<AiModelOption[]>([]);
const fetchedModelsAt = ref<number | null>(null);
const modelsError = ref('');
const modelSearch = ref('');
const manualModelMode = ref(false);

const form = reactive({
  mode: 'cloud' as AiServiceMode,
  provider: 'openai' as AiProvider,
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: '',
  clearApiKey: false,
});

const returnTo = computed(() => {
  const raw = typeof route.query.returnTo === 'string' ? route.query.returnTo : '';
  return raw.startsWith('/') ? raw : '';
});

const returnLabel = computed(() =>
  returnTo.value.includes('openCreator=ai-adjust') ? '返回 AI 调整' : '返回 AI 创作',
);

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

const visiblePresets = computed(() => {
  if (form.mode === 'local') {
    return AI_ENDPOINT_PRESETS.filter((p) => p.mode === 'local');
  }
  if (form.mode === 'cloud') {
    return AI_ENDPOINT_PRESETS.filter((p) => p.mode === 'cloud');
  }
  return AI_ENDPOINT_PRESETS;
});

const endpointPresetOptions = computed<SelectOption[]>(() => [
  ...visiblePresets.value.map((preset) => ({
    value: preset.id,
    label: `${preset.label}（${preset.baseUrl.replace(/^https?:\/\//, '')}）`,
  })),
  { value: CUSTOM_PRESET_ID, label: '自定义服务地址（手动填写）' },
]);

const activePresetId = computed(() => {
  const normalized = normalizeUrl(form.baseUrl);
  const matched = visiblePresets.value.find((p) => normalizeUrl(p.baseUrl) === normalized);
  return matched ? matched.id : CUSTOM_PRESET_ID;
});

function selectEndpointPreset(presetId: string): void {
  if (presetId === CUSTOM_PRESET_ID) {
    return;
  }
  const preset = AI_ENDPOINT_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    return;
  }
  form.baseUrl = preset.baseUrl;
  form.provider = preset.provider;
  fetchedModels.value = [];
  fetchedModelsAt.value = null;
  modelsError.value = '';
  modelSearch.value = '';
}

const filteredModels = computed(() => {
  const q = modelSearch.value.trim().toLowerCase();
  if (!q) {
    return fetchedModels.value;
  }
  return fetchedModels.value.filter(
    (m) =>
      m.id.toLowerCase().includes(q) ||
      (m.name ? m.name.toLowerCase().includes(q) : false),
  );
});

const modelSelectOptions = computed<SelectOption[]>(() => {
  const opts: SelectOption[] = filteredModels.value.map((m) => ({
    value: m.id,
    label: m.name && m.name !== m.id ? `${m.id}（${m.name}）` : m.id,
    mono: true,
  }));
  const current = form.model.trim();
  if (current && !opts.some((o) => o.value === current)) {
    opts.unshift({
      value: current,
      label:
        fetchedModels.value.length > 0
          ? `${current}（当前已选）`
          : `${current}（当前配置 · 点击右侧获取列表）`,
      mono: true,
    });
  }
  return opts;
});

const canFetchModels = computed(() => {
  if (!form.baseUrl.trim() || fetchingModels.value) {
    return false;
  }
  if (form.mode === 'local') {
    return true;
  }
  const hasNewKey = form.apiKey.trim().length > 0;
  const hasSavedKey = Boolean(config.value?.hasApiKey) && !form.clearApiKey;
  return hasNewKey || hasSavedKey;
});

function syncFromConfig(cfg: AiConfigSummary): void {
  form.mode = cfg.mode;
  form.provider = cfg.provider;
  form.baseUrl = cfg.baseUrl;
  form.model = cfg.model;
  form.apiKey = '';
  form.clearApiKey = false;
}

const isDirty = computed(() => {
  if (!config.value) {
    return false;
  }
  return (
    form.mode !== config.value.mode ||
    form.provider !== config.value.provider ||
    form.baseUrl.trim() !== config.value.baseUrl ||
    form.model.trim() !== config.value.model ||
    form.apiKey.trim().length > 0 ||
    form.clearApiKey
  );
});

const canEnable = computed(
  () =>
    Boolean(config.value) &&
    !isDirty.value &&
    config.value!.lastTestStatus === 'passed',
);

function selectMode(mode: AiServiceMode): void {
  form.mode = mode;
  fetchedModels.value = [];
  fetchedModelsAt.value = null;
  modelsError.value = '';
  modelSearch.value = '';

  if (mode === 'local') {
    const localMatch = AI_ENDPOINT_PRESETS.find(
      (p) => p.mode === 'local' && normalizeUrl(p.baseUrl) === normalizeUrl(form.baseUrl),
    );
    if (!localMatch) {
      const ollama = AI_ENDPOINT_PRESETS.find((p) => p.id === 'ollama')!;
      form.provider = ollama.provider;
      form.baseUrl = ollama.baseUrl;
    }
  } else if (mode === 'cloud') {
    const cloudMatch = AI_ENDPOINT_PRESETS.find(
      (p) => p.mode === 'cloud' && normalizeUrl(p.baseUrl) === normalizeUrl(form.baseUrl),
    );
    if (!cloudMatch) {
      const openai = AI_ENDPOINT_PRESETS.find((p) => p.id === 'openai')!;
      form.provider = openai.provider;
      form.baseUrl = openai.baseUrl;
    }
  } else {
    form.provider = 'openai-compatible';
  }
}

async function loadConfig(): Promise<void> {
  loading.value = true;
  errorMsg.value = '';
  try {
    const res = await aiApi.adminGetConfig();
    config.value = res.config;
    syncFromConfig(res.config);
  } catch (error) {
    errorMsg.value = formatErrorMessage(error, '加载 AI 配置失败');
  } finally {
    loading.value = false;
  }
}

async function fetchModels(): Promise<void> {
  if (!form.baseUrl.trim()) {
    modelsError.value = '请先选择或填写服务地址';
    return;
  }
  fetchingModels.value = true;
  modelsError.value = '';
  modelSearch.value = '';
  try {
    const res = await aiApi.adminListModels({
      mode: form.mode,
      provider: form.provider,
      baseUrl: form.baseUrl.trim(),
      apiKey: form.apiKey.trim() || undefined,
      clearApiKey: form.clearApiKey || undefined,
    });
    fetchedModels.value = res.models;
    fetchedModelsAt.value = res.fetchedAt;
    if (res.models.length === 0) {
      modelsError.value = '服务已连通，但未返回可用模型列表；可检查权限或切换手动输入';
      return;
    }
    manualModelMode.value = false;
    if (!form.model.trim() || !res.models.some((m) => m.id === form.model.trim())) {
      form.model = res.models[0]!.id;
    }
    toast.show(`已获取 ${res.models.length} 个可用模型`);
  } catch (error) {
    modelsError.value = formatErrorMessage(error, '获取模型列表失败，请检查服务地址与 API Key');
  } finally {
    fetchingModels.value = false;
  }
}

async function saveConfig(): Promise<void> {
  saving.value = true;
  errorMsg.value = '';
  lastTest.value = null;
  lastTestElapsedMs.value = null;
  try {
    const res = await aiApi.adminUpdateConfig({
      mode: form.mode,
      provider: form.provider,
      baseUrl: form.baseUrl.trim(),
      model: form.model.trim(),
      apiKey: form.apiKey.trim() || undefined,
      clearApiKey: form.clearApiKey || undefined,
    });
    config.value = res.config;
    syncFromConfig(res.config);
    toast.show('AI 配置已保存（核心配置变更已重置测试状态，请先执行连接测试）');
  } catch (error) {
    errorMsg.value = formatErrorMessage(error, '保存 AI 配置失败');
  } finally {
    saving.value = false;
  }
}

async function testConnection(): Promise<void> {
  if (isDirty.value) {
    errorMsg.value = '存在未保存的配置改动，请先保存后再执行测试';
    return;
  }
  testing.value = true;
  errorMsg.value = '';
  const startedAt = Date.now();
  try {
    const res = await aiApi.adminTestConfig();
    lastTestElapsedMs.value = Math.max(1, Date.now() - startedAt);
    config.value = res.config;
    lastTest.value = res.result;
    if (res.result.ok) {
      toast.show('AI 连接与 SVG 合规测试通过，现在可启用服务');
    } else {
      errorMsg.value = res.result.message;
    }
  } catch (error) {
    errorMsg.value = formatErrorMessage(error, '测试连接失败');
  } finally {
    testing.value = false;
  }
}

async function toggleEnabled(): Promise<void> {
  if (!config.value) {
    return;
  }
  const next = !config.value.enabled;
  toggling.value = true;
  errorMsg.value = '';
  try {
    const res = await aiApi.adminToggleConfig({ enabled: next });
    config.value = res.config;
    toast.show(next ? '已开启平台 AI 图标服务' : '已关闭平台 AI 图标服务');
  } catch (error) {
    errorMsg.value = formatErrorMessage(error, '切换 AI 服务开关失败');
  } finally {
    toggling.value = false;
  }
}

onMounted(() => {
  void loadConfig();
});
</script>

<template>
  <div class="ai-config-root ai-skin" data-testid="admin-ai-config">
    <!-- Full-width concentric radial-arc purple AI band -->
    <header class="ai-band ai-config-band">
      <div class="ai-band-left">
        <div class="ai-title-row">
          <span class="ai-spark"><AppIcon name="sparkle" :size="16" /></span>
          <h2>AI 图标服务</h2>
          <span v-if="config" class="tag" :class="config.enabled ? 'tag-ai' : ''">
            {{ config.enabled ? '已启用' : '已关闭' }}
          </span>
          <span
            v-if="config"
            class="tag"
            :class="{
              'tag-mint': config.lastTestStatus === 'passed',
              'tag-danger': config.lastTestStatus === 'failed',
            }"
          >
            {{
              config.lastTestStatus === 'passed'
                ? '测试已通过'
                : config.lastTestStatus === 'failed'
                  ? '测试失败'
                  : '尚未测试'
            }}
          </span>
        </div>
        <p class="field-hint">
          为团队项目草稿提供单色 24×24 SVG 图标生成与画布局部 AI 修改能力。密钥在服务端使用 AES-256-GCM 加密落盘，永不回显明文。
        </p>
      </div>

      <div class="ai-band-right">
        <button
          v-if="returnTo"
          type="button"
          class="btn btn-ai-ghost"
          @click="router.push(returnTo)"
        >
          <AppIcon name="back" :size="14" />
          <span>{{ returnLabel }}</span>
        </button>

        <button
          v-if="config"
          type="button"
          class="btn"
          :class="config.enabled ? '' : 'btn-ai'"
          :disabled="toggling || (!config.enabled && !canEnable)"
          :title="!config.enabled && !canEnable ? '需先保存配置并通过连接与 SVG 合规测试后方可开启' : ''"
          @click="toggleEnabled"
        >
          {{ toggling ? '切换中...' : config.enabled ? '关闭 AI 服务' : '启用 AI 服务' }}
        </button>
      </div>
    </header>

    <div class="ai-config-body">
      <div v-if="loading && !config" class="field-hint">正在加载 AI 配置...</div>

      <template v-else-if="config">
        <!-- Purple-bordered data minimization privacy notice -->
        <div class="ai-privacy-notice" role="note">
          <AppIcon name="sparkle" :size="14" />
          <span>外部服务仅应收到必要描述、选区和你允许的参考图形，不发送整个项目库。</span>
        </div>

        <div v-if="errorMsg" class="form-error" role="alert">{{ errorMsg }}</div>

        <!-- Config form -->
        <div class="card-box ai-form-card">
          <!-- 1. Service Mode -->
          <div class="field">
            <label class="field-label">接入模式</label>
            <div class="mode-cards">
              <button
                type="button"
                class="mode-card"
                :class="{ active: form.mode === 'cloud' }"
                @click="selectMode('cloud')"
              >
                <strong>云端 API</strong>
                <span>OpenAI / Claude / DeepSeek / 通义千问等主流云服务</span>
              </button>
              <button
                type="button"
                class="mode-card"
                :class="{ active: form.mode === 'local' }"
                @click="selectMode('local')"
              >
                <strong>本地模型</strong>
                <span>内网 Ollama / LM Studio / vLLM，无需外网密钥</span>
              </button>
              <button
                type="button"
                class="mode-card"
                :class="{ active: form.mode === 'custom' }"
                @click="selectMode('custom')"
              >
                <strong>自定义网关</strong>
                <span>企业内网 OpenAI 兼容代理或自建聚合网关</span>
              </button>
            </div>
          </div>

          <!-- 2. Provider Preset + Protocol -->
          <div class="grid-2">
            <div class="field">
              <label class="field-label">供应商服务地址预设</label>
              <RSelect
                id="ai-endpoint-preset"
                :model-value="activePresetId"
                :options="endpointPresetOptions"
                aria-label="选择主流模型供应商服务地址"
                data-testid="ai-endpoint-preset"
                @update:model-value="selectEndpointPreset"
              />
            </div>

            <div class="field">
              <label class="field-label">接口协议</label>
              <RSelect
                :model-value="form.provider"
                :options="AI_PROVIDER_OPTIONS"
                aria-label="接口协议"
                @update:model-value="(val) => (form.provider = val as AiProvider)"
              />
            </div>
          </div>

          <!-- 3. Editable Base URL -->
          <div class="field">
            <label class="field-label" for="ai-base-url">
              服务地址 (Base URL · 可从上方预设选择，也可直接修改或填写自定义地址)
            </label>
            <input
              id="ai-base-url"
              v-model="form.baseUrl"
              type="text"
              class="input mono"
              data-testid="ai-base-url-input"
              placeholder="https://api.openai.com/v1"
            />
          </div>

          <!-- 4. API Key -->
          <div class="field">
            <div class="key-label-row">
              <label class="field-label">
                API Key（{{ form.mode === 'local' ? '本地模式可选' : '加密保存，不回显明文' }}）
              </label>
              <span v-if="config.hasApiKey && !form.clearApiKey" class="tag tag-mint">
                已保存加密密钥
              </span>
            </div>
            <div class="key-input-row">
              <input
                v-model="form.apiKey"
                type="password"
                class="input mono"
                autocomplete="new-password"
                :placeholder="config.hasApiKey ? '留空将保留已保存的密钥，输入新密钥可覆盖' : '输入服务商 API Key...'"
              />
              <button
                v-if="config.hasApiKey"
                type="button"
                class="btn"
                @click="
                  form.clearApiKey = !form.clearApiKey;
                  if (form.clearApiKey) form.apiKey = '';
                "
              >
                {{ form.clearApiKey ? '撤销清空' : '清空已存密钥' }}
              </button>
            </div>
          </div>

          <!-- 5. Model Selection (Auto-fetch + RSelect dropdown) -->
          <div class="field">
            <div class="key-label-row">
              <label class="field-label">模型名称</label>
              <div class="model-head-right">
                <span v-if="fetchedModels.length > 0" class="tag tag-mint">
                  已获取 {{ fetchedModels.length }} 个模型
                </span>
                <button
                  type="button"
                  class="btn btn-flat btn-xs model-manual-toggle"
                  @click="manualModelMode = !manualModelMode"
                >
                  {{ manualModelMode ? '切换回下拉选择' : '接口不支持拉取？手动填写' }}
                </button>
              </div>
            </div>

            <div v-if="!manualModelMode && fetchedModels.length > 8" class="search-box model-filter-box">
              <span class="search-box-icon"><AppIcon name="search" :size="13" /></span>
              <input
                v-model="modelSearch"
                type="text"
                class="input"
                :placeholder="`筛选已获取的 ${fetchedModels.length} 个模型（共匹配 ${filteredModels.length} 个）`"
              />
              <button
                v-if="modelSearch"
                type="button"
                class="search-box-clear"
                aria-label="清空模型筛选"
                @click="modelSearch = ''"
              >
                <AppIcon name="close" :size="12" />
              </button>
            </div>

            <div class="model-select-row">
              <div class="model-control-wrap">
                <RSelect
                  v-if="!manualModelMode"
                  v-model="form.model"
                  :options="modelSelectOptions"
                  mono
                  placeholder="请先点击右侧「获取模型列表」"
                  empty-text="未找到匹配的模型，请调整筛选词或重新获取"
                  aria-label="选择模型名称"
                  data-testid="ai-model-select"
                />
                <input
                  v-else
                  v-model="form.model"
                  type="text"
                  class="input mono"
                  placeholder="输入自定义模型 ID，如 gpt-4o-mini"
                />
              </div>

              <button
                type="button"
                class="btn btn-ai-ghost"
                data-testid="ai-fetch-models-btn"
                :disabled="!canFetchModels"
                :title="!canFetchModels && form.mode !== 'local' ? '请先填写服务地址与 API Key（或保留已存密钥）' : ''"
                @click="fetchModels"
              >
                <AppIcon name="refresh" :size="14" />
                <span>{{ fetchingModels ? '获取中...' : '获取模型列表' }}</span>
              </button>
            </div>

            <div v-if="modelsError" class="form-error" role="alert">{{ modelsError }}</div>
            <span v-else class="field-hint">
              <template v-if="fetchedModelsAt">
                已于 {{ formatDateTime(fetchedModelsAt) }} 从当前服务地址拉取模型列表；选中后请点击「保存配置」。
              </template>
              <template v-else>
                填写服务地址与 API Key（本地模式免密）后，点击「获取模型列表」即可直接从下拉列表选择可用模型，无需手填。
              </template>
            </span>
          </div>

          <div class="ai-form-foot">
            <div class="field-hint">
              <template v-if="config.lastTestedAt">
                上次测试：{{ formatDateTime(config.lastTestedAt) }}
                <span v-if="config.lastTestMessage"> · {{ config.lastTestMessage }}</span>
              </template>
              <template v-else>修改任意配置并保存后，需通过「连接 + SVG 合规测试」才能开启服务。</template>
            </div>

            <div class="ai-form-btns">
              <button
                type="button"
                class="btn"
                :disabled="!isDirty || saving"
                @click="saveConfig"
              >
                {{ saving ? '保存中...' : '保存配置' }}
              </button>
              <button
                type="button"
                class="btn btn-ai"
                :disabled="testing || isDirty"
                @click="testConnection"
              >
                <AppIcon name="sparkle" :size="14" />
                <span>{{ testing ? '测试连接与 SVG 校验中...' : '测试连接与 SVG 合规' }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Test Result Verification Card -->
        <div v-if="lastTest" class="card-box ai-test-card">
          <div class="ai-test-head">
            <strong>最近一次实测报告</strong>
            <span class="mono">
              {{ lastTestElapsedMs ? `${lastTestElapsedMs} ms` : formatDateTime(lastTest.testedAt) }}
            </span>
          </div>
          <div class="ai-test-checks">
            <span class="tag" :class="lastTest.connected ? 'tag-mint' : 'tag-danger'">
              {{ lastTest.connected ? '✓ 接口连通' : '× 接口未连通' }}
            </span>
            <span class="tag" :class="lastTest.svgCompliant ? 'tag-mint' : 'tag-danger'">
              {{ lastTest.svgCompliant ? '✓ 单色 24×24 SVG 合规' : '× SVG 未通过规范校验' }}
            </span>
          </div>
          <p class="field-hint">{{ lastTest.message }}</p>
          <div v-if="lastTest.sampleSvg" class="ai-sample-box">
            <span class="field-label">实测返回样本</span>
            <div class="ai-sample-glyphs">
              <SvgGlyph :svg="lastTest.sampleSvg" :size="16" />
              <SvgGlyph :svg="lastTest.sampleSvg" :size="24" />
              <SvgGlyph :svg="lastTest.sampleSvg" :size="36" />
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ai-config-root {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.ai-config-band {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

.ai-band-left {
  flex: 1;
  min-width: 260px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ai-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ai-title-row h2 {
  font-size: 18px;
  font-weight: 700;
}

.ai-spark {
  color: var(--violet);
  display: inline-flex;
}

.ai-band-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ai-config-body {
  padding: 22px var(--pad) 72px;
  max-width: 960px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.ai-privacy-notice {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid rgba(var(--violet-rgb), 0.35);
  border-left: 3px solid var(--violet);
  background: var(--violet-soft);
  color: var(--ink);
  font-size: 13px;
}

.ai-privacy-notice :deep(svg) {
  color: var(--violet);
  flex-shrink: 0;
}

.ai-form-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.mode-cards {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.mode-card {
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 12px 14px;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: border-color 0.12s, background 0.12s;
}

.mode-card strong {
  font-size: 13.5px;
}

.mode-card span {
  font-size: 12px;
  color: var(--ink-3);
}

.mode-card:hover {
  border-color: var(--violet);
}

.mode-card.active {
  border-color: var(--violet);
  background: var(--violet-soft);
  box-shadow: inset 0 0 0 1px var(--violet);
}

.key-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.key-input-row,
.model-select-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.model-control-wrap {
  flex: 1;
  min-width: 0;
}

.model-head-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.model-manual-toggle {
  color: var(--ink-3);
  font-size: 11.5px;
}

.model-manual-toggle:hover {
  color: var(--violet);
}

.model-filter-box {
  margin-bottom: 4px;
}

.ai-form-foot {
  padding-top: 12px;
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.ai-form-btns {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.ai-test-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ai-test-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.ai-test-checks {
  display: flex;
  gap: 8px;
}

.ai-sample-box {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 14px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

.ai-sample-glyphs {
  display: flex;
  align-items: center;
  gap: 14px;
  color: var(--ink);
}

@media (max-width: 720px) {
  .mode-cards {
    grid-template-columns: 1fr;
  }

  .model-select-row {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
