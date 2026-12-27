<script setup lang="ts">
import {
  AI_PROVIDER_CATALOG,
  AI_PROVIDER_CATALOG_META,
  availableModels,
  type AiCatalog,
  type AiChange,
  type AiManagedModel,
  type AiProvider,
  type AiProviderCatalogEntry,
  type AiServiceMode,
  type ReasoningEffort,
} from '@rinova/shared';
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { modelCombobox } from './model-combobox';
import { modelTests, testSummary } from './model-tests';
import {
  PROVIDER_INTERFACE_KINDS,
  canSubmitPresetProvider,
  filterProviderPresets,
  getInterfaceKindOption,
  isPresetBaseUrlModified,
  isValidHttpBaseUrl,
  resolveUniqueProviderName,
  validatePresetProviderSubmission,
  type ProviderFilterScope,
} from './provider-presets';
import { aiApi } from '../../api/ai';
import { ApiError } from '../../api/client';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { effortOptions } from '../workbench/reasoning-effort';
import AiModelPicker from '../AiModelPicker.vue';
import AiProviderLogo from './AiProviderLogo.vue';
import RInput from '../base/RInput.vue';
import RSelect from '../base/RSelect.vue';
import RSwitch from '../base/RSwitch.vue';
import RModal from '../base/RModal.vue';
import AppIcon from '../base/AppIcon.vue';

const route = useRoute();
const toast = useToastStore();
const returnTo = computed(() =>
  typeof route.query.returnTo === 'string' && route.query.returnTo.startsWith('/workbench/')
    ? route.query.returnTo
    : '',
);
const catalog = ref<AiCatalog>({ revision: 0, enabled: false, connections: [], defaultKey: null });
const active = ref('');
const current = computed(() => catalog.value.connections.find((c) => c.id === active.value));
const owner = computed(() =>
  catalog.value.connections.find((c) => c.models.some((m) => m.key === catalog.value.defaultKey)),
);
const primary = computed(() => owner.value?.models.find((m) => m.key === catalog.value.defaultKey));
const choices = computed(() => availableModels(catalog.value));
const previews = reactive(['AI 创作', 'AI 调整'].map((title) => ({ title, key: '', effort: '' })));
function selectPreview(p: (typeof previews)[number], key: string) {
  p.key = key;
  p.effort = choices.value.find((m) => m.key === key)?.initial ?? '';
}
function reset() {
  previews.forEach((p) =>
    selectPreview(p, choices.value.length ? (catalog.value.defaultKey ?? '') : ''),
  );
}
function sync(next: AiCatalog) {
  const prev = choices.value;
  const changed = next.defaultKey !== catalog.value.defaultKey;
  catalog.value = next;
  active.value = current.value?.id ?? next.connections[0]?.id ?? '';
  for (const p of previews) {
    const m = choices.value.find((x) => x.key === p.key);
    if (changed || !m) selectPreview(p, next.enabled ? (next.defaultKey ?? '') : '');
    else if (prev.find((x) => x.key === p.key)?.initial !== m.initial) selectPreview(p, m.key);
  }
}
const checks = modelTests(async key => {
  try {
    sync(await aiApi.change(catalog.value.revision, { action: 'test', key }));
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) sync(await aiApi.catalog());
    throw e;
  }
});
const working = ref(false);
const busy = computed(() => working.value || checks.pending.size > 0);
const error = ref(''),
  dialog = ref<'connection' | 'model' | ''>(''),
  editing = ref(''),
  deleteConfirm = ref<{ kind: 'connection' | 'model'; id: string; name: string } | null>(null);
const modelTouched = reactive({
  model: false,
  displayName: false,
  submitted: false,
});
const form = reactive({
  name: '',
  mode: 'cloud' as AiServiceMode,
  provider: 'openai' as AiProvider,
  baseUrl: '',
  apiKey: '',
  clearApiKey: false,
  model: '',
  displayName: '',
  initial: '',
});
const interfaceKinds = PROVIDER_INTERFACE_KINDS.map(({ value, label }) => ({ value, label }));
const currentInterfaceKind = computed(() => `${form.mode}:${form.provider}`);
const currentInterfaceOption = computed(() => getInterfaceKindOption(form.mode, form.provider));
function setInterfaceKind(composite: string) {
  const [m, p] = composite.split(':') as [AiServiceMode, AiProvider];
  if (!m || !p) return;

  form.mode = m;
  form.provider = p;
  if (!editing.value) form.apiKey = '';
}
async function runDeleteConfirm() {
  const target = deleteConfirm.value;
  if (!target || busy.value) return;
  if (target.kind === 'connection') {
    await change({ action: 'delete_connection', connectionId: target.id });
  } else {
    await change({ action: 'delete_model', key: target.id });
  }
  if (!error.value) {
    deleteConfirm.value = null;
  }
}
const usePreset = ref(true);
const presetId = ref('');
const presetQuery = ref('');
const presetScope = ref<ProviderFilterScope>('all');
const presetBaseUrl = ref('');
const presetApiKey = ref('');
const unsupportedNotice = ref('');
const presetBaseUrlInput = ref<HTMLInputElement>();

const filteredPresets = computed(() =>
  filterProviderPresets(AI_PROVIDER_CATALOG, presetQuery.value, presetScope.value),
);
const selectedPreset = computed<AiProviderCatalogEntry | undefined>(() =>
  AI_PROVIDER_CATALOG.find((item) => item.id === presetId.value && item.supported),
);
const resolvedPresetName = computed(() =>
  selectedPreset.value
    ? resolveUniqueProviderName(
        selectedPreset.value.label,
        catalog.value.connections.map((c) => c.name),
      )
    : '',
);
const selectedPresetInterface = computed(() =>
  selectedPreset.value?.mode && selectedPreset.value?.provider
    ? getInterfaceKindOption(selectedPreset.value.mode, selectedPreset.value.provider)
    : null,
);
const presetUrlModified = computed(() =>
  isPresetBaseUrlModified(selectedPreset.value, presetBaseUrl.value),
);
const presetCanSubmit = computed(() =>
  canSubmitPresetProvider(selectedPreset.value, presetBaseUrl.value, presetApiKey.value),
);
const customCanSubmit = computed(() =>
  Boolean(form.name.trim() && form.baseUrl.trim()),
);

function selectPreset(entry: AiProviderCatalogEntry) {
  if (!entry.supported) {
    unsupportedNotice.value = `${entry.label}：${entry.unsupportedReason ?? '当前暂不支持'}`;
    return;
  }
  presetId.value = entry.id;
  presetBaseUrl.value = entry.baseUrl ?? '';
  unsupportedNotice.value = '';
  error.value = '';
}
function resetPresetBaseUrl() {
  if (!selectedPreset.value?.baseUrl) return;
  presetBaseUrl.value = selectedPreset.value.baseUrl;
  error.value = '';
  void nextTick(() => presetBaseUrlInput.value?.focus());
}
function applyCustomQuickFill(kind: 'ollama' | 'lmstudio') {
  const existing = catalog.value.connections.map((c) => c.name);
  if (kind === 'ollama') {
    form.name = resolveUniqueProviderName('本机 Ollama', existing);
    setInterfaceKind('local:ollama');
    form.baseUrl = 'http://127.0.0.1:11434';
  } else {
    form.name = resolveUniqueProviderName('LM Studio 本机', existing);
    setInterfaceKind('local:openai-compatible');
    form.baseUrl = 'http://127.0.0.1:1234/v1';
  }
  form.apiKey = '';
  error.value = '';
}
function switchTab(next: boolean) {
  if (usePreset.value === next) return;
  usePreset.value = next;
  error.value = '';
  unsupportedNotice.value = '';
}
function moveTab(event: KeyboardEvent) {
  const group = (event.currentTarget as HTMLElement).parentElement;
  switchTab(!usePreset.value);
  void nextTick(() => group?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
}
const keyOrigin = computed(() => {
  if (!editing.value || !current.value?.hasApiKey || form.apiKey.trim() || form.clearApiKey)
    return;
  try {
    const origin = new URL(form.baseUrl).origin;
    if (new URL(current.value.baseUrl).origin !== origin) return origin;
  } catch {
    // 无效地址交由服务端校验。
  }
});
const combo = modelCombobox(form, () => !!editing.value);
const { expanded, active: activeOption, matches: modelOptions } = combo;
const listbox = ref<HTMLElement>();
watch(activeOption, (index) => {
  if (index >= 0) listbox.value?.children[index]?.scrollIntoView({ block: 'nearest' });
}, { flush: 'post' });
const field = ref<HTMLInputElement>();
let trigger: HTMLElement | null = null;
function open(kind: 'connection' | 'model', id = '') {
  trigger = document.activeElement as HTMLElement;
  editing.value = id;
  error.value = '';
  modelTouched.model = false;
  modelTouched.displayName = false;
  modelTouched.submitted = false;
  combo.replace([]);
  const c = current.value,
    m = c?.models.find((x) => x.key === id);
  Object.assign(form, {
    name: c && id ? c.name : '',
    mode: c && id ? c.mode : 'cloud',
    provider: c && id ? c.provider : 'openai-compatible',
    baseUrl: c && id ? c.baseUrl : '',
    apiKey: '',
    clearApiKey: false,
    model: m?.model ?? '',
    displayName: m?.displayName ?? '',
    initial: m?.initial ?? '',
  });
  usePreset.value = !id && kind === 'connection';
  presetQuery.value = '';
  presetScope.value = 'all';
  unsupportedNotice.value = '';
  presetApiKey.value = '';
  const defaultPreset = AI_PROVIDER_CATALOG.find((entry) => entry.supported);
  if (usePreset.value && defaultPreset) {
    presetId.value = defaultPreset.id;
    presetBaseUrl.value = defaultPreset.baseUrl ?? '';
  } else {
    presetId.value = '';
    presetBaseUrl.value = '';
  }
  dialog.value = kind;
  void nextTick(() => field.value?.focus());
}
function close() {
  if (busy.value) return;
  form.apiKey = '';
  presetApiKey.value = '';
  unsupportedNotice.value = '';
  dialog.value = '';
  error.value = '';
  void nextTick(() => trigger?.focus());
}
async function perform(job: () => Promise<void>) {
  if (busy.value) return;
  working.value = true;
  error.value = '';
  try {
    await job();
  } catch (e) {
    error.value = formatErrorMessage(e, '操作失败，请重试');
    if (e instanceof ApiError && e.status === 409) {
      try {
        sync(await aiApi.catalog());
        error.value = '已刷新配置，请核对后重新操作';
      } catch {
        error.value = '配置有变化，请刷新页面';
      }
    }
  } finally {
    working.value = false;
  }
}
function load() {
  return perform(async () => {
    sync(await aiApi.catalog());
    checks.failures.clear();
  });
}
onMounted(load);
async function change(input: AiChange) {
  const addingConnection = input.action === 'connection' && !input.connectionId;
  await perform(async () => {
    const next = await aiApi.change(catalog.value.revision, input);
    sync(next);
    if (addingConnection) active.value = next.connections.at(-1)!.id;
  });
  if (!busy.value && !error.value && dialog.value) {
    close();
    if (addingConnection) {
      toast.show(`已添加服务商「${input.name.trim()}」，下一步请在右侧添加并测试模型`, 'ok');
    }
  }
}
const fetchingModels = ref(false);
async function list() {
  if (busy.value || editing.value || !current.value) return;
  const c = current.value;
  fetchingModels.value = true;
  combo.replace([]);
  await perform(async () => {
    const { models } = await aiApi.adminListModels({
      connectionId: c.id,
      baseUrl: c.baseUrl,
      mode: c.mode,
      provider: c.provider,
    });
    if (!form.model.trim()) modelTouched.model = false;
    combo.replace(models);
    if (!models.length) error.value = '未返回模型，请手动输入 ID';
  });
  fetchingModels.value = false;
  // 等待表单解除 inert 后再聚焦，失败或空列表时仍可直接手填。
  await nextTick();
  field.value?.focus();
}
const nameError = computed(() => {
  if (!form.displayName.trim()) return editing.value ? '请填写显示名' : '';
  return catalog.value.connections.some((c) =>
    c.models.some(
      (m) =>
        m.key !== editing.value &&
        m.displayName.toLowerCase() === form.displayName.trim().toLowerCase(),
    ),
  )
    ? '此显示名已被使用'
    : '';
});
const idError = computed(() =>
  !form.model.trim()
    ? '请填写模型 ID'
    : !editing.value && current.value?.models.some((m) => m.model === form.model.trim())
      ? '同服务商下模型 ID 重复'
      : '',
);
const showIdError = computed(() =>
  (modelTouched.model || modelTouched.submitted) ? idError.value : '',
);
const showNameError = computed(() =>
  (modelTouched.displayName || modelTouched.submitted) ? nameError.value : '',
);
function save() {
  if (busy.value) return;
  if (dialog.value === 'connection') {
    if (!editing.value && usePreset.value) {
      const entry = selectedPreset.value;
      const validationError = validatePresetProviderSubmission(
        entry,
        presetBaseUrl.value,
        presetApiKey.value,
      );
      if (validationError || !entry?.mode || !entry.provider) {
        error.value = validationError || '请选择有效的映射服务商';
        return;
      }
      void change({
        action: 'connection',
        name: resolvedPresetName.value || entry.label,
        mode: entry.mode,
        provider: entry.provider,
        baseUrl: presetBaseUrl.value.trim(),
        apiKey: presetApiKey.value.trim(),
      });
      return;
    }
    const { mode, provider, baseUrl, apiKey, clearApiKey, name } = form;
    if (!name.trim() || !baseUrl.trim()) {
      error.value = '请填写服务商名称和 Base URL';
      return;
    }
    if (!isValidHttpBaseUrl(baseUrl)) {
      error.value = 'Base URL 必须以 http:// 或 https:// 开头，且不能包含凭据、查询参数或锚点';
      return;
    }
    const confirmedKeyOrigin = keyOrigin.value;
    if (confirmedKeyOrigin && !window.confirm(
      `服务地址已跨来源变更。后续请求会把已保存的 API Key 发送至 ${confirmedKeyOrigin}，确认信任该地址并沿用密钥？`,
    )) return;
    void change({
      action: 'connection',
      confirmedKeyOrigin,
      connectionId: editing.value || undefined,
      name: name.trim(),
      mode,
      provider,
      baseUrl: baseUrl.trim(),
      apiKey,
      clearApiKey,
    });
  } else {
    modelTouched.submitted = true;
    if (idError.value || nameError.value || !current.value) return;
    const values = {
      displayName: form.displayName,
      initial: (form.initial || null) as ReasoningEffort | null,
    };
    void change(
      editing.value
        ? { action: 'edit', key: editing.value, ...values }
        : { action: 'add', connectionId: current.value.id, model: form.model, ...values },
    );
  }
}
function moveProvider(e: KeyboardEvent) {
  if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key) || working.value) return;
  e.preventDefault();
  const list = catalog.value.connections;
  const from = list.findIndex((c) => c.id === active.value);
  const next =
    (from + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1) + list.length) % list.length;
  active.value = list[next]!.id;
  ((e.currentTarget as HTMLElement).children[next] as HTMLElement)?.focus();
}
function toggle(m: AiManagedModel) {
  if (m.key === catalog.value.defaultKey) {
    error.value = '请先将其他已启用模型设为平台默认。只剩默认模型时可关闭全局服务。';
    return;
  }
  void change({ action: 'enable', key: m.key, enabled: !m.enabled });
}
</script>
<template>
  <div class="ai-admin" data-testid="admin-ai-config">
    <header class="ai-admin-top">
      <p class="field-hint">
        每家服务商共用一套连接配置。通过检测并启用后，模型可用于 AI 创作和 AI 调整。
      </p>
      <div class="line">
        <RouterLink v-if="returnTo" :to="returnTo"
          >返回{{ returnTo.includes('ai-adjust') ? 'AI 调整' : 'AI 创作' }}</RouterLink
        >
        <button class="btn btn-sm" :disabled="busy" @click="load">刷新</button>
        全局服务
        <RSwitch
          aria-label="全局服务"
          :model-value="catalog.enabled"
          :disabled="busy || !primary"
          @change="change({ action: 'service', enabled: $event })"
        />
      </div>
    </header>
    <p v-if="working && !dialog" role="status">正在处理，请稍候…</p>
    <p v-if="error && !dialog" role="alert">{{ error }}</p>
    <div class="config">
      <aside>
        <header>
          <h3>服务商</h3>
          <button :disabled="busy" @click="open('connection')">＋ 添加服务商</button>
        </header>
        <nav @keydown="moveProvider">
          <button
            v-for="c in catalog.connections"
            :key="c.id"
            :aria-pressed="active === c.id"
            :disabled="working"
            :title="c.name"
            @click="
              active = c.id;
              error = '';
            "
          >
            <i>{{ c.name.slice(0, 1) }}</i><span
              ><b>{{ c.name }}</b
              ><small
                >已启用 {{ c.models.filter((m) => m.enabled).length }} /
                {{ c.models.length }} 个模型</small
              ></span
            >
          </button>
        </nav>
        <button v-if="owner" class="primary" :disabled="busy" @click="active = owner.id">
          <small>全平台默认模型</small><b>{{ primary?.displayName }}</b
          >{{ owner.name }}
        </button>
        <p v-else>首次启用时请指定平台默认，再开启全局服务。</p>
      </aside>
      <main v-if="current">
        <header>
          <h3>{{ current.name }}</h3>
          <div class="line">
            <button class="btn btn-sm" :disabled="busy" @click="open('connection', current.id)">
              <AppIcon name="sliders" /> 编辑连接
            </button>
            <button
              class="btn btn-sm btn-danger"
              :disabled="busy"
              @click="deleteConfirm = { kind: 'connection', id: current.id, name: current.name }"
            >
              <AppIcon name="trash" :size="13" /> 删除服务商
            </button>
          </div>
        </header>
        <div class="summary">
          <div>
            <small>接口地址 · {{ current.provider }}</small
            ><span class="mono">{{ current.baseUrl }}</span>
          </div>
          <div>
            <small>API 密钥</small
            >{{ current.hasApiKey ? '已配置' : current.mode === 'local' ? '本地免密' : '未配置' }}
          </div>
        </div>
        <header>
          <h3>模型列表</h3>
          <button class="btn btn-blue" :disabled="busy" @click="open('model')">＋ 添加模型</button>
        </header>
        <p v-if="!current.models.length">
          添加模型后，点击「测试连接」检测连通性、图标合规性和对话。检测会多次请求该模型。
        </p>
        <div v-else class="row labels">
          <span>显示名 / 模型 ID</span><span>默认推理强度</span><span>启用</span
          ><span>平台默认</span><span>操作</span>
        </div>
        <div v-for="m in current.models" :key="m.key" class="row">
          <div>
            <b :title="m.displayName">{{ m.displayName }}</b
            ><small class="mono">{{ m.model }}</small>
            <small role="status" aria-live="polite">
              <strong v-if="checks.pending.has(m.key)">{{ checks.label(m.key) }}…</strong>
              <span v-else-if="checks.failures.has(m.key)" class="failed">
                连接失败 · {{ checks.failures.get(m.key) }}
              </span>
              <span v-else-if="m.lastTestStatus === 'untested'">待测试</span>
              <span v-else :class="m.lastTestStatus === 'passed' ? 'good' : 'failed'">
                <strong>{{ testSummary(m).label }}</strong>
                <template v-if="testSummary(m).detail"> · {{ testSummary(m).detail }}</template>
              </span>
            </small>
          </div>
          <RSelect
            :options="effortOptions()"
            :model-value="m.initial ?? ''"
            :disabled="busy"
            :aria-label="m.displayName + ' 默认推理强度'"
            @change="
              change({
                action: 'edit',
                key: m.key,
                displayName: m.displayName,
                initial: ($event || null) as ReasoningEffort | null,
              })
            "
          />
          <RSwitch
            :model-value="m.enabled"
            :disabled="busy || !primary || m.lastTestStatus !== 'passed'"
            :aria-label="'启用 ' + m.displayName"
            @change="toggle(m)"
          />
          <span v-if="primary?.key === m.key" class="badge">✓ 平台默认</span>
          <button
            v-else-if="!primary"
            :disabled="busy || m.lastTestStatus !== 'passed'"
            @click="change({ action: 'enable', key: m.key, enabled: true, makeDefault: true })"
          >
            启用并设为默认
          </button>
          <button
            v-else
            :disabled="busy || !m.enabled"
            @click="change({ action: 'default', key: m.key })"
          >
            设为默认
          </button>
          <div class="line">
            <button
              :aria-busy="checks.pending.has(m.key)"
              :disabled="working || checks.pending.has(m.key)"
              title="将请求此模型生成一枚测试图标"
              @click="error = ''; checks.test(m.key)"
            >
              <i v-if="checks.pending.has(m.key)" class="test-spinner" aria-hidden="true"></i>
              {{ checks.label(m.key) }}</button
            ><button :disabled="busy" @click="open('model', m.key)">编辑</button
            ><button
              :disabled="busy"
              class="del-link"
              @click="deleteConfirm = { kind: 'model', id: m.key, name: m.displayName }"
            >
              删除
            </button>
          </div>
        </div>
      </main>
      <main v-else>
        <h3>{{ busy ? '正在读取配置' : '尚未添加服务商' }}</h3>
        <p>添加云端、本地或自定义兼容服务，再为它配置模型。</p>
      </main>
    </div>
    <header>
      <h3>
        用户端预览　<span class="badge">{{ choices.length }} 个模型可用</span>
      </h3>
      <button @click="reset">恢复平台默认 ↺</button>
    </header>
    <div class="previews">
      <section v-for="p in previews" :key="p.title">
        <AppIcon :name="p.title === 'AI 创作' ? 'sparkle' : 'crop'" :size="42" />
        <div>
          <header>
            <strong>{{ p.title }}</strong
            ><small>{{
              p.key && p.key === catalog.defaultKey
                ? '平台默认'
                : choices.find((x) => x.key === p.key)?.connectionName
            }}</small>
          </header>
          <div class="pair">
            <label
              >模型<AiModelPicker
                :model-value="p.key"
                :models="choices"
                :default-key="catalog.defaultKey"
                @update:model-value="selectPreview(p, $event)"
            /></label>
            <label
              >推理强度<RSelect
                v-model="p.effort"
                :options="effortOptions()"
                :disabled="!p.key"
            /></label>
          </div>
        </div>
      </section>
    </div>
    <p>预览仅显示已生效的模型。选择「默认」时请求不传强度。请按模型文档选择，服务商可能忽略设置，平台无法确认是否生效。</p>
    <RModal
      :open="!!dialog"
      size="sm"
      :title="
        dialog === 'connection'
          ? editing
            ? '编辑连接'
            : '添加服务商'
          : editing
            ? '编辑模型'
            : '添加模型'
      "
      @close="close"
    >
      <template v-if="dialog === 'connection' && !editing" #subhead>
        <div class="ledger-tabs" role="tablist" aria-label="添加方式">
          <button
            id="ai-tab-preset"
            type="button"
            class="ledger-tab"
            role="tab"
            :aria-selected="usePreset"
            aria-controls="ai-panel-preset"
            :tabindex="usePreset ? 0 : -1"
            @click="switchTab(true)"
            @keydown.left.prevent="moveTab($event)"
            @keydown.right.prevent="moveTab($event)"
          >
            <span>映射服务商</span>
            <span class="ledger-tab-meta">{{ AI_PROVIDER_CATALOG_META.totalCount }} 家目录</span>
          </button>
          <button
            id="ai-tab-custom"
            type="button"
            class="ledger-tab"
            role="tab"
            :aria-selected="!usePreset"
            aria-controls="ai-panel-custom"
            :tabindex="!usePreset ? 0 : -1"
            @click="switchTab(false)"
            @keydown.left.prevent="moveTab($event)"
            @keydown.right.prevent="moveTab($event)"
          >
            <span>自定义</span>
            <span class="ledger-tab-meta">本地 / 第三方</span>
          </button>
        </div>
      </template>
      <form id="ai-admin-dialog-form" class="config-form" :inert="busy" @submit.prevent="save">
        <template v-if="dialog === 'connection'">
          <div
            v-if="!editing && usePreset"
            id="ai-panel-preset"
            role="tabpanel"
            aria-labelledby="ai-tab-preset"
            class="preset-panel full-row-field"
          >
            <div class="provider-section">
              <div class="section-head">
                <span class="section-title">选择服务商</span>
                <span class="section-note">自动匹配协议与默认地址，地址可直接修改</span>
              </div>
              <div class="provider-toolbar">
                <div class="search-box provider-search">
                  <span class="search-box-icon" aria-hidden="true">
                    <AppIcon name="search" :size="14" />
                  </span>
                  <input
                    v-model="presetQuery"
                    type="text"
                    class="input"
                    placeholder="搜索全部服务商（名称、ID、别名或域名）"
                    aria-label="搜索服务商"
                    data-testid="ai-provider-search-input"
                  />
                  <button
                    v-if="presetQuery"
                    type="button"
                    class="search-box-clear"
                    aria-label="清空搜索"
                    @click="presetQuery = ''"
                  >
                    <AppIcon name="close" :size="13" />
                  </button>
                </div>
                <div class="seg-filter provider-scope" role="group" aria-label="兼容状态筛选">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: presetScope === 'all' }"
                    @click="presetScope = 'all'"
                  >
                    全部 {{ AI_PROVIDER_CATALOG_META.totalCount }}
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: presetScope === 'supported' }"
                    @click="presetScope = 'supported'"
                  >
                    可用 {{ AI_PROVIDER_CATALOG_META.supportedCount }}
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ active: presetScope === 'unsupported' }"
                    @click="presetScope = 'unsupported'"
                  >
                    暂不支持 {{ AI_PROVIDER_CATALOG_META.unsupportedCount }}
                  </button>
                </div>
              </div>
              <div class="provider-matrix-scroll">
                <div
                  v-if="filteredPresets.length"
                  class="provider-matrix"
                  role="group"
                  aria-label="服务商目录"
                  data-testid="ai-provider-matrix"
                >
                  <button
                    v-for="entry in filteredPresets"
                    :key="entry.id"
                    type="button"
                    class="vendor-cell"
                    :class="{ 'is-unsupported': !entry.supported }"
                    :aria-pressed="entry.supported ? presetId === entry.id : undefined"
                    :aria-disabled="!entry.supported || undefined"
                    :title="entry.supported ? `${entry.label} · ${entry.baseUrl}` : entry.unsupportedReason"
                    :data-provider-id="entry.id"
                    @click="selectPreset(entry)"
                  >
                    <span class="vendor-emblem">
                      <AiProviderLogo :logo="entry.logo" :name="entry.label" :size="19" />
                    </span>
                    <span class="vendor-info">
                      <span class="vendor-name">{{ entry.label }}</span>
                      <span class="vendor-sub">{{ entry.subtitle }}</span>
                    </span>
                    <span v-if="entry.supported" class="vendor-check" aria-hidden="true">
                      <svg width="11" height="11" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M3 8.5l3.2 3.2L13 4.8"
                          stroke="currentColor"
                          stroke-width="2.2"
                          stroke-linecap="square"
                        />
                      </svg>
                    </span>
                    <span v-else class="vendor-unsupported-tag">暂不支持</span>
                  </button>
                </div>
                <div v-else class="provider-empty">
                  <span>未找到匹配「{{ presetQuery }}」的服务商</span>
                  <button
                    type="button"
                    class="quick-fill-btn"
                    @click="presetQuery = ''; presetScope = 'all'"
                  >
                    重置筛选
                  </button>
                </div>
              </div>
              <div v-if="unsupportedNotice" class="unsupported-notice" role="status">
                <span>{{ unsupportedNotice }}</span>
                <button type="button" class="quick-fill-btn" @click="switchTab(false)">
                  前往自定义
                </button>
              </div>
            </div>

            <div class="matched-wrap" data-testid="ai-matched-spec">
              <div v-if="selectedPreset && selectedPresetInterface" class="matched-bar">
                <span class="matched-title">
                  <AiProviderLogo :logo="selectedPreset.logo" :name="selectedPreset.label" :size="16" />
                  <span>{{ selectedPreset.label }}</span>
                  <span
                    v-if="resolvedPresetName && resolvedPresetName !== selectedPreset.label"
                    class="matched-dup"
                  >
                    （存为 {{ resolvedPresetName }}）
                  </span>
                </span>
                <span class="matched-meta-right">
                  <span class="matched-proto">{{ selectedPresetInterface.label }}</span>
                  <span class="matched-badge">已匹配</span>
                </span>
              </div>
              <div v-else class="matched-empty">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="2" y="2" width="12" height="12" stroke="currentColor" stroke-width="1.4" />
                  <path d="M8 5v3.5M8 11h.01" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" />
                </svg>
                <span>请先在上方选择一家兼容的服务商，系统将自动匹配接口类型并填入默认 Base URL。</span>
              </div>
            </div>

            <div class="field">
              <div class="field-label-row">
                <span class="field-label-left">
                  <label class="field-label" for="ai-preset-base-url">
                    Base URL<span class="field-req" aria-hidden="true"> *</span>
                  </label>
                  <span
                    v-if="presetUrlModified"
                    class="modified-tag"
                    data-testid="ai-preset-url-modified"
                  >
                    已自定义
                  </span>
                </span>
                <button
                  type="button"
                  class="reset-url-btn"
                  :disabled="!presetUrlModified"
                  title="恢复该服务商的默认地址"
                  data-testid="ai-preset-url-reset"
                  @click="resetPresetBaseUrl"
                >
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M3.2 7.5A4.8 4.8 0 1 1 4.6 11.4M3.2 3.8v3.7h3.7"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="square"
                    />
                  </svg>
                  <span>恢复默认</span>
                </button>
              </div>
              <input
                id="ai-preset-base-url"
                ref="presetBaseUrlInput"
                v-model="presetBaseUrl"
                type="text"
                class="input mono"
                :class="{ 'has-error': Boolean(error && !isValidHttpBaseUrl(presetBaseUrl)) }"
                :disabled="!selectedPreset"
                placeholder="选择服务商后自动填入默认地址"
                data-testid="ai-preset-base-url-input"
                @input="error = ''"
              />
              <span class="field-hint">
                <template v-if="!selectedPreset">
                  选择服务商后自动填入默认地址，支持直接编辑。
                </template>
                <template v-else-if="presetUrlModified">
                  默认地址：<span class="mono">{{ selectedPreset.baseUrl }}</span>
                </template>
                <template v-else>
                  已填入目录默认地址，如需走反代或镜像网关可直接编辑。
                </template>
              </span>
            </div>

            <RInput
              v-model="presetApiKey"
              label="API 密钥"
              type="password"
              autocomplete="new-password"
              password-toggle
              mono
              :disabled="!selectedPreset"
              :required="selectedPreset?.requiresApiKey !== false"
              :placeholder="
                selectedPreset?.requiresApiKey === false
                  ? '本地模式可留空免密'
                  : '输入服务商密钥（加密存储，保存后不回显）'
              "
              :hint="
                selectedPreset?.requiresApiKey === false
                  ? '本地服务通常无需密钥；若开启了本地鉴权可在此填写。'
                  : '密钥仅加密存储在服务端，保存后永不回显。'
              "
              data-testid="ai-preset-api-key-input"
              @update:model-value="error = ''"
            />
          </div>

          <div
            v-else
            :id="editing ? undefined : 'ai-panel-custom'"
            :role="editing ? undefined : 'tabpanel'"
            :aria-labelledby="editing ? undefined : 'ai-tab-custom'"
            class="custom-stack full-row-field"
          >
            <div v-if="!editing" class="custom-note">
              <span>适用于本地 Ollama / LM Studio 或第三方兼容网关</span>
              <div class="quick-fills">
                <button
                  type="button"
                  class="quick-fill-btn"
                  data-testid="ai-quick-ollama"
                  @click="applyCustomQuickFill('ollama')"
                >
                  Ollama 示例
                </button>
                <button
                  type="button"
                  class="quick-fill-btn"
                  data-testid="ai-quick-lmstudio"
                  @click="applyCustomQuickFill('lmstudio')"
                >
                  LM Studio
                </button>
              </div>
            </div>

            <div class="full-row-field">
              <RInput
                v-model="form.name"
                label="名称"
                placeholder="例如：团队网关 / 本机 Ollama"
                required
                @update:model-value="error = ''"
              />
            </div>

            <div class="full-row-field">
              <span class="field-label">接口类型</span>
              <RSelect
                :model-value="currentInterfaceKind"
                :options="interfaceKinds"
                aria-label="接口类型"
                @change="setInterfaceKind"
              />
            </div>

            <div class="full-row-field">
              <RInput
                v-model="form.baseUrl"
                label="Base URL"
                :placeholder="currentInterfaceOption.placeholder"
                mono
                required
                data-testid="ai-base-url-input"
                @update:model-value="
                  error = '';
                  !editing && (form.apiKey = '');
                "
              />
            </div>

            <div class="full-row-field" :class="{ 'key-field': editing && current?.hasApiKey }">
              <label v-if="editing && current?.hasApiKey" class="clear-key">
                <input
                  v-model="form.clearApiKey"
                  type="checkbox"
                  @change="form.apiKey = ''"
                />
                清除已保存密钥
              </label>
              <RInput
                v-model="form.apiKey"
                label="API 密钥"
                type="password"
                autocomplete="new-password"
                password-toggle
                mono
                :disabled="form.clearApiKey"
                :placeholder="
                  editing && current?.hasApiKey
                    ? form.clearApiKey
                      ? '保存后清除密钥'
                      : '已加密保存（不回显），留空沿用'
                    : currentInterfaceOption.local
                      ? '本地模式可留空免密'
                      : '输入服务商密钥（加密存储，保存后不回显）'
                "
                :hint="
                  form.clearApiKey
                    ? '保存后将清除原密钥，取消勾选可继续沿用。'
                    : currentInterfaceOption.local
                      ? '本地服务通常无需密钥；若开启了本地鉴权可在此填写。'
                      : '密钥仅加密存储在服务端，保存后永不回显。'
                "
                @update:model-value="error = ''"
              />
            </div>

            <p v-if="editing" class="full-row-field">
              修改接口类型、Base URL 或密钥会停用该服务商下的
              {{ current?.models.length }}
              个模型并重置测试结果，需逐一重新测试通过后启用。
            </p>
          </div>
        </template>
        <template v-else>
          <div class="full-row-field model-id-field">
            <div class="model-id-heading">
              <label for="ai-model-id">模型 ID</label>
              <button
                v-if="!editing"
                data-testid="ai-fetch-models-btn"
                type="button"
                :aria-busy="fetchingModels"
                :disabled="busy || (!current?.hasApiKey && current?.mode !== 'local')"
                @click="list"
              >
                {{ fetchingModels ? '正在获取…' : '获取模型列表' }}
              </button>
            </div>
            <div class="model-combobox">
              <input
                id="ai-model-id"
                ref="field"
                v-model="form.model"
                :readonly="!!editing"
                :role="editing ? undefined : 'combobox'"
                :aria-expanded="editing ? undefined : expanded"
                :aria-controls="expanded ? 'ai-model-options' : undefined"
                :aria-autocomplete="editing ? undefined : 'list'"
                :aria-activedescendant="activeOption >= 0 ? 'ai-model-option-' + activeOption : undefined"
                autocomplete="off"
                placeholder="手动输入 ID，或获取列表后按名称或 ID 搜索"
                class="input mono"
                maxlength="120"
                @focus="combo.show"
                @click="combo.show"
                @input="modelTouched.model = true; combo.show()"
                @keydown="combo.keydown"
                @blur="combo.close(); modelTouched.model = true"
              />
              <div v-if="expanded" id="ai-model-options" ref="listbox" role="listbox"
                aria-label="可选模型" class="model-options">
                <div
                  v-for="(item, index) in modelOptions"
                  :id="'ai-model-option-' + index"
                  :key="item.id"
                  role="option"
                  :aria-selected="activeOption === index"
                  @mousedown.prevent
                  @click="combo.choose(index)"
                >
                  <span class="mono">{{ item.id }}</span>
                  <small v-if="item.name && item.name !== item.id"> · {{ item.name }}</small>
                </div>
                <div v-if="!modelOptions.length" role="option" aria-disabled="true">
                  没有匹配项，可直接使用输入的模型 ID
                </div>
              </div>
            </div>
            <small v-if="showIdError && (!expanded || form.model.trim()) && !fetchingModels" class="failed">{{ showIdError }}</small>
          </div>
          <label class="full-row-field"
            >显示名称{{ editing ? '' : '（选填，默认使用模型 ID）' }}<input
              v-model="form.displayName"
              maxlength="120"
              class="input"
              @input="modelTouched.displayName = true"
              @blur="modelTouched.displayName = true"
            /><small v-if="showNameError" class="failed">{{ showNameError }}</small></label
          >
          <label class="full-row-field"
            >默认推理强度<RSelect
              v-model="form.initial"
              :options="effortOptions()"
          /></label>
          <p class="full-row-field">未知能力仅支持默认。添加后须通过连接、SVG 合规和对话检测才能启用。</p>
        </template>
        <div v-if="error" class="form-error full-row-field" role="alert">{{ error }}</div>
      </form>
      <template #footer>
        <span v-if="dialog === 'connection' && !editing" class="modal-foot-note">
          下一步在右侧添加并测试模型
        </span>
        <div class="modal-foot-actions">
          <button type="button" class="btn" :disabled="busy" @click="close">取消</button>
          <button
            type="submit"
            form="ai-admin-dialog-form"
            class="btn btn-blue"
            :disabled="
              busy ||
              (dialog === 'connection' && !editing && (usePreset ? !presetCanSubmit : !customCanSubmit))
            "
            data-testid="ai-dialog-submit-btn"
          >
            {{
              dialog === 'connection'
                ? editing
                  ? '保存配置'
                  : '确定添加'
                : editing
                  ? '保存'
                  : '确定添加'
            }}
          </button>
        </div>
      </template>
    </RModal>

    <RModal
      :open="Boolean(deleteConfirm)"
      :title="
        deleteConfirm?.kind === 'connection'
          ? `删除服务商「${deleteConfirm.name}」？`
          : `删除模型「${deleteConfirm?.name ?? ''}」？`
      "
      size="sm"
      @close="!busy && (deleteConfirm = null)"
    >
      <p>
        {{
          deleteConfirm?.kind === 'connection'
            ? '删除后其下模型与服务端保存的加密密钥将一并移除，成员端不再可选。'
            : '删除后成员端将不再可选该模型。'
        }}
      </p>
      <div v-if="error" class="form-error" role="alert">{{ error }}</div>
      <template #footer>
        <button type="button" class="btn" :disabled="busy" @click="deleteConfirm = null">
          取消
        </button>
        <button
          type="button"
          class="btn btn-danger-solid"
          :disabled="busy"
          @click="runDeleteConfirm"
        >
          确认删除
        </button>
      </template>
    </RModal>
  </div>
</template>
<style scoped>
/* ===== 方案 A · 底线分栏式 添加服务商弹窗 ===== */
.ledger-tabs {
  display: flex;
  align-items: stretch;
  gap: 24px;
  padding: 0 22px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}
.ledger-tab {
  position: relative;
  padding: 10px 2px 12px;
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  color: var(--ink-2);
  font-size: 13.5px;
  font-weight: 500;
  background: transparent;
  transition: color 0.14s var(--ease);
}
.ledger-tab:hover {
  color: var(--ink);
}
.ledger-tab-meta {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--ink-3);
  font-weight: 400;
  transition: color 0.14s var(--ease);
}
.ledger-tab[aria-selected='true'] {
  color: var(--ink);
  font-weight: 700;
}
.ledger-tab[aria-selected='true'] .ledger-tab-meta {
  color: var(--accent);
  font-weight: 600;
}
.ledger-tab[aria-selected='true']::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 3px;
  background: var(--accent);
}

.preset-panel,
.custom-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.provider-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.section-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
}
.section-note {
  font-size: 11.5px;
  color: var(--ink-3);
}

.provider-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.provider-search {
  flex: 1 1 220px;
}
.provider-scope {
  flex-shrink: 0;
}
.provider-scope .seg-btn {
  padding: 0 9px;
  font-size: 11.5px;
}

.provider-matrix-scroll {
  border: 1px solid var(--line);
  background: var(--bg);
  max-height: 224px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.provider-matrix {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1px;
  background: var(--line);
}
.vendor-cell {
  position: relative;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 13px;
  background: var(--bg);
  color: var(--ink);
  text-align: left;
  min-width: 0;
  transition: background 0.14s var(--ease);
}
.vendor-cell:hover:not(.is-unsupported) {
  background: var(--bg-subtle);
}
.vendor-cell[aria-pressed='true'] {
  background: var(--accent-soft);
  z-index: 2;
}
.vendor-cell[aria-pressed='true']::before {
  content: '';
  position: absolute;
  inset: -1px;
  border: 2px solid var(--accent);
  pointer-events: none;
}
.vendor-cell.is-unsupported {
  background: color-mix(in srgb, var(--bg-subtle) 65%, var(--bg));
  cursor: not-allowed;
}
.vendor-cell.is-unsupported:hover {
  background: var(--bg-subtle);
}
.vendor-emblem {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  transition: border-color 0.14s var(--ease), background 0.14s var(--ease);
}
.vendor-cell[aria-pressed='true'] .vendor-emblem {
  background: var(--bg);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
}
.vendor-cell.is-unsupported .vendor-emblem {
  opacity: 0.72;
}
.vendor-info {
  min-width: 0;
  flex: 1;
  padding-right: 18px;
}
.vendor-cell.is-unsupported .vendor-info {
  padding-right: 54px;
}
.vendor-name {
  display: block;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.vendor-cell[aria-pressed='true'] .vendor-name {
  color: var(--accent);
}
.vendor-cell.is-unsupported .vendor-name {
  color: var(--ink-2);
}
.vendor-sub {
  display: block;
  font-size: 11px;
  color: var(--ink-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 1px;
}
.vendor-check {
  position: absolute;
  top: 0;
  right: 0;
  width: 18px;
  height: 18px;
  background: var(--accent);
  color: var(--button);
  display: none;
  place-items: center;
}
.vendor-cell[aria-pressed='true'] .vendor-check {
  display: grid;
}
.vendor-unsupported-tag {
  position: absolute;
  top: 6px;
  right: 6px;
  font-family: var(--mono);
  font-size: 10px;
  line-height: 16px;
  padding: 0 5px;
  border: 1px solid color-mix(in srgb, var(--amber) 40%, var(--line));
  background: var(--amber-soft);
  color: var(--amber);
  white-space: nowrap;
}

.provider-empty {
  padding: 20px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12.5px;
  color: var(--ink-3);
}
.unsupported-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 11px;
  border: 1px solid color-mix(in srgb, var(--amber) 40%, var(--line));
  border-left: 3px solid var(--amber);
  background: var(--amber-soft);
  color: var(--ink-2);
  font-size: 12px;
  line-height: 1.45;
}

.matched-wrap {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}
.matched-empty {
  padding: 12px 14px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-3);
}
.matched-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 9px 14px;
  min-height: 42px;
  background: color-mix(in srgb, var(--accent) 5%, var(--bg-subtle));
}
.matched-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 650;
  color: var(--ink);
  min-width: 0;
}
.matched-dup {
  font-weight: 400;
  color: var(--ink-3);
  font-size: 11.5px;
}
.matched-meta-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.matched-proto {
  font-size: 11.5px;
  color: var(--ink-2);
  padding: 1px 7px;
  border: 1px solid var(--line);
  background: var(--bg);
}
.matched-badge {
  font-family: var(--mono);
  font-size: 10.5px;
  padding: 1px 6px;
  border: 1px solid color-mix(in srgb, var(--mint) 40%, var(--line));
  background: var(--mint-soft);
  color: var(--mint);
}

.field-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.field-label-left {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.field-label-left .field-label {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin: 0;
}
.field-req {
  color: var(--danger);
}
.modified-tag {
  font-family: var(--mono);
  font-size: 10.5px;
  padding: 0 5px;
  line-height: 17px;
  border: 1px solid color-mix(in srgb, var(--amber) 45%, var(--line));
  background: var(--amber-soft);
  color: var(--amber);
}
.reset-url-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--accent);
  background: transparent;
  padding: 2px 6px;
  border: 1px solid transparent;
  transition: background 0.12s var(--ease), border-color 0.12s var(--ease), opacity 0.12s var(--ease);
}
.reset-url-btn:hover:not(:disabled) {
  background: var(--accent-soft);
  border-color: color-mix(in srgb, var(--accent) 35%, var(--line));
}
.reset-url-btn:disabled {
  color: var(--ink-3);
  opacity: 0.6;
  cursor: default;
}

.custom-note {
  padding: 10px 12px;
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  font-size: 12px;
  color: var(--ink-2);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.quick-fills {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
.quick-fill-btn {
  padding: 3px 8px;
  font-size: 11.5px;
  font-family: var(--mono);
  border: 1px solid var(--line-strong);
  background: var(--bg);
  color: var(--ink-2);
  white-space: nowrap;
  flex-shrink: 0;
  transition: border-color 0.12s var(--ease), color 0.12s var(--ease), background 0.12s var(--ease);
}
.quick-fill-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
}

.modal-foot-note {
  margin-right: auto;
  font-size: 12px;
  color: var(--ink-3);
}
.modal-foot-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.ai-admin {
  flex: 1;
  padding: 0;
  background: transparent;
  font-size: 14px;
}
header,
.line,
section,
nav button {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
header,
.line {
  flex-wrap: wrap;
}
header {
  justify-content: space-between;
}
h2,
h3,
p {
  margin: 0;
  overflow-wrap: anywhere;
}
h2 {
  font-size: 21px;
}
h3 {
  font-size: 16px;
}
p,
small,
label,
.labels {
  font-size: 12px;
  color: var(--ink-2);
}
p {
  margin: 8px 0;
  line-height: 1.7;
}
small,
b {
  display: block;
  overflow-wrap: anywhere;
  margin: 4px 0;
}
.good {
  color: var(--mint);
}
.ai-admin [role='alert'],
.failed {
  color: var(--warn);
}
.ai-admin button:not(.btn):not([role='switch']):not(.r-select-trigger) {
  background: transparent;
  color: var(--accent);
  font-size: 13px;
}
.model-id-heading button {
  background: transparent;
  color: var(--accent);
  font-size: 13px;
}
button:disabled {
  opacity: 0.45;
}
.config,
.previews {
  display: grid;
  grid-template-columns: 246px minmax(0, 1fr);
  margin: 16px 0 24px;
}
.config,
section {
  background: var(--bg);
  border: 1px solid var(--line);
}
aside {
  display: flex;
  flex-direction: column;
  background: color-mix(in srgb, var(--bg-subtle) 55%, var(--bg));
  padding: 22px 12px;
  border-right: 1px solid var(--line);
}
aside header {
  padding: 0 10px 14px;
}
nav button {
  padding: 15px 12px;
  width: 100%;
  text-align: left;
  margin: 4px 0;
}
nav button:not([aria-pressed='true']) b {
  font-weight: 500;
}
nav button[aria-pressed='true'] {
  background: var(--accent-soft) !important;
  font-weight: 600;
}
nav span,
section > div {
  min-width: 0;
  flex: 1;
}
b {
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
nav i {
  background: var(--accent);
  color: var(--button);
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  font: 600 16px var(--sans);
}
.del-link {
  color: var(--danger) !important;
}
.full-row-field.key-field {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  min-width: 0;
}
.key-field > .field {
  display: contents;
}
.key-field :deep(.field-label) {
  grid-area: 1 / 1;
}
.key-field :deep(.input-reveal-wrap),
.key-field :deep(.field-hint) {
  grid-column: 1 / -1;
}
.clear-key {
  grid-area: 1 / 2;
  justify-self: end;
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 28px;
  color: var(--ink-2);
  font-size: 12px;
  cursor: pointer;
}
.clear-key input {
  margin: 0;
  accent-color: var(--danger);
}
.clear-key:has(:checked) {
  color: var(--danger);
}
.model-id-field {
  min-width: 0;
}
.model-combobox {
  position: relative;
  min-width: 0;
}
.model-combobox > input {
  width: 100%;
}
.model-options {
  position: absolute;
  inset: calc(100% + 4px) 0 auto;
  z-index: 2;
  box-shadow: 0 6px 16px color-mix(in srgb, var(--ink) 12%, transparent);
  min-width: 0;
  max-height: min(30vh, 200px);
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg);
}
.model-options [role="option"] {
  padding: 9px 12px;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.model-options [aria-selected="true"],
.model-options [aria-selected]:hover {
  color: var(--accent);
  background: var(--accent-soft);
}
.model-options [aria-disabled] {
  color: var(--ink-2);
  cursor: default;
}
.model-id-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 12px;
}
.model-id-heading button {
  padding: 2px 0;
  min-height: 28px;
  border: 0;
  white-space: nowrap;
}
.model-id-heading button:enabled:hover {
  text-decoration: underline;
}
.full-row-field {
  grid-column: 1 / -1;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.primary {
  margin: auto 8px 0;
  padding: 16px 0 0;
  border-top: 1px solid var(--line);
  text-align: left;
  overflow-wrap: anywhere;
}
main {
  container-type: inline-size;
  padding: 22px 26px;
  min-width: 0;
}
.summary,
.pair,
.row {
  display: grid;
  align-items: center;
  gap: 16px;
}
.summary,
.pair {
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
}
.summary,
.labels {
  background: var(--bg-subtle);
}
.summary {
  margin: 18px 0 22px;
  padding: 14px 18px;
  overflow-wrap: anywhere;
  font-size: 13px;
}
.row {
  grid-template-columns: minmax(0, 1fr) minmax(90px, 18%) 52px 100px 152px;
  padding: 11px 12px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}
.row > .line {
  flex-wrap: nowrap;
  gap: 10px;
  overflow-x: auto;
}
.row > .line > button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding-inline: 0;
  white-space: nowrap;
}
.row > .line > button:first-child {
  min-width: 64px;
}
.labels {
  margin-top: 12px;
  font-size: 12px;
}
.badge {
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12px;
  padding: 5px 8px;
}
.previews {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 10px;
}
section {
  padding: 18px;
  gap: 20px;
  color: var(--accent);
}
section > svg {
  background: var(--bg-vellum);
  padding: 18px;
  box-sizing: content-box;
}
.pair {
  margin-top: 12px;
}
.config-form,
.config-form > label,
.pair > label {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.config-form {
  gap: 16px;
}
@media (max-width: 700px) {
  .ledger-tabs {
    padding: 0 16px;
    gap: 18px;
  }
  .provider-toolbar {
    flex-direction: column;
    align-items: stretch;
  }
  .provider-scope {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .provider-scope .seg-btn {
    justify-content: center;
    padding: 0 6px;
  }
  .vendor-cell {
    padding: 9px 10px;
    gap: 8px;
  }
  .vendor-emblem {
    width: 26px;
    height: 26px;
  }
  .vendor-emblem :deep(img) {
    width: 15px;
    height: 15px;
  }
  .vendor-info {
    padding-right: 12px;
  }
  .vendor-cell.is-unsupported .vendor-info {
    padding-right: 46px;
  }
  .vendor-name {
    font-size: 12.5px;
  }
  .vendor-sub {
    font-size: 10.5px;
  }
  .modal-foot-note {
    display: none;
  }
}
@media (max-width: 930px) {
  .config,
  .previews {
    grid-template-columns: minmax(0, 1fr);
  }
  nav {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(105px, 1fr);
    overflow: auto;
  }
  nav button {
    flex-direction: column;
    padding: 8px;
    gap: 0;
  }
  nav span {
    max-width: 100%;
  }
  .primary {
    display: flex;
    gap: 10px;
    align-items: center;
    flex-wrap: wrap;
  }
  aside {
    padding: 12px;
    border: 0;
  }
  main {
    padding: 16px;
  }
}
@media (max-width: 680px) {
  section > svg {
    display: none;
  }
  .summary,
  .pair {
    grid-template-columns: 1fr;
  }
  .ai-admin {
    padding: 18px 10px;
  }
}
@container (max-width: 620px) {
  .labels {
    display: none;
  }
  .row {
    grid-template-columns: minmax(0, 1fr) 104px;
    padding: 12px 0;
    gap: 8px;
  }
  .row > :nth-child(3) {
    grid-area: 1/2;
    justify-self: end;
  }
  .row .line {
    grid-column: 1/-1;
  }
}
button[aria-busy=true]:disabled { opacity: 1; font-weight: 700; color: var(--accent); }
.test-spinner { display: inline-block; width: 14px; height: 14px; vertical-align: middle; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: testing .7s linear infinite; }
@keyframes testing { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .test-spinner { animation: none; } }
</style>
