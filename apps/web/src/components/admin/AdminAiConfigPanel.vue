<script setup lang="ts">
import {
  AI_CLOUD_PRESETS,
  availableModels,
  type AiCatalog,
  type AiChange,
  type AiManagedModel,
  type AiServiceMode,
  type AiProvider,
  type ReasoningEffort,
} from '@rinova/shared';
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { modelCombobox } from './model-combobox';
import { modelTests, testSummary } from './model-tests';
import { aiApi } from '../../api/ai';
import { ApiError } from '../../api/client';
import { formatErrorMessage } from '../../utils/error-messages';
import { effortOptions } from '../workbench/reasoning-effort';
import AiModelPicker from '../AiModelPicker.vue';
import RInput from '../base/RInput.vue';
import RSelect from '../base/RSelect.vue';
import RSwitch from '../base/RSwitch.vue';
import RModal from '../base/RModal.vue';
import AppIcon from '../base/AppIcon.vue';

const route = useRoute();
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
const interfaceKinds = [
  { value: 'cloud:openai-compatible', label: 'OpenAI 兼容（云端）' },
  { value: 'cloud:openai', label: 'OpenAI 官方协议' },
  { value: 'cloud:anthropic', label: 'Anthropic (Claude)' },
  { value: 'custom:openai-compatible', label: '自定义兼容接口' },
  { value: 'local:openai-compatible', label: '本地免密（OpenAI 兼容 / vLLM / LM Studio）' },
  { value: 'local:ollama', label: '本地免密（Ollama）' },
];
const currentInterfaceKind = computed(() => `${form.mode}:${form.provider}`);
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
const preset = ref('');
function selectPreset(id: string) {
  const entry = AI_CLOUD_PRESETS.find((item) => item.id === id);
  let name = entry?.label ?? '';
  const used = catalog.value.connections.map(c => c.name.toLowerCase());
  for (let n = 2; entry && used.includes(name.toLowerCase()); n++) name = entry.label + ' ' + n;
  preset.value = id;
  Object.assign(form, {
    name,
    mode: entry?.mode ?? 'cloud',
    provider: entry?.provider ?? 'openai-compatible',
    baseUrl: entry?.baseUrl ?? '',
    apiKey: '',
  });
  error.value = '';
}
function switchTab(next: boolean) {
  if (usePreset.value === next) return;
  usePreset.value = next;
  selectPreset('');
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
    provider: c && id ? c.provider : 'openai',
    baseUrl: c && id ? c.baseUrl : '',
    apiKey: '',
    clearApiKey: false,
    model: m?.model ?? '',
    displayName: m?.displayName ?? '',
    initial: m?.initial ?? '',
  });
  usePreset.value = !id && kind === 'connection';
  preset.value = '';
  dialog.value = kind;
  void nextTick(() => field.value?.focus());
}
function close() {
  if (busy.value) return;
  form.apiKey = '';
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
  await perform(async () => {
    const next = await aiApi.change(catalog.value.revision, input);
    sync(next);
    if (input.action === 'connection' && !input.connectionId)
      active.value = next.connections.at(-1)!.id;
  });
  if (!busy.value && !error.value && dialog.value) close();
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
    const { mode, provider, baseUrl, apiKey, clearApiKey, name } = form;
    if (usePreset.value && (!preset.value || !apiKey.trim())) return;
    if (!name.trim() || !baseUrl.trim()) {
      error.value = '请填写服务商名称和地址';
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
      name,
      mode,
      provider,
      baseUrl,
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
      <form id="ai-admin-dialog-form" class="config-form" :inert="busy" @submit.prevent="save">
        <template v-if="dialog === 'connection'">
          <div v-if="!editing" class="provider-tabs full-row-field" role="tablist" aria-label="添加方式">
            <button v-for="tab in [true, false]" :key="String(tab)" type="button" role="tab"
              :aria-selected="usePreset === tab" @click="switchTab(tab)"
              :tabindex="usePreset === tab ? 0 : -1"
              @keydown.left.prevent="moveTab($event)"
              @keydown.right.prevent="moveTab($event)">
              {{ tab ? '预设服务商' : '自定义' }}
            </button>
          </div>
          <template v-if="usePreset">
            <div class="provider-grid full-row-field">
              <button v-for="entry in AI_CLOUD_PRESETS" :key="entry.id" type="button"
                :aria-pressed="preset === entry.id" @click="preset !== entry.id && selectPreset(entry.id)">
                {{ entry.label }}
              </button>
            </div>
            <div v-if="preset" class="full-row-field">
              {{ form.name }} · {{ interfaceKinds.find(item => item.value === currentInterfaceKind)?.label }}
              <div class="mono" style="overflow-wrap: anywhere">{{ form.baseUrl }}</div>
            </div>
          </template>
          <template v-else>
            <div class="full-row-field">
              <RInput
                v-model="form.name"
                label="名称"
                placeholder="例如：云端服务商 A"
                required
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
                placeholder="https://api.example.com/v1"
                mono
                required
                data-testid="ai-base-url-input"
                @update:model-value="!editing && (form.apiKey = '')"
              />
            </div>
          </template>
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
              label="API Key"
              type="password"
              autocomplete="new-password"
              password-toggle
              mono
              :disabled="form.clearApiKey || (usePreset && !preset)"
              :required="usePreset"
              :placeholder="
                editing && current?.hasApiKey
                  ? (form.clearApiKey ? '保存后清除密钥' : '已加密保存（不回显），留空沿用')
                  : form.mode === 'local'
                    ? '本地模式可留空免密'
                    : '输入服务商密钥（加密存储，保存后不回显）'
              "
              :hint="form.clearApiKey
                ? '保存后将清除原密钥，取消勾选可继续沿用。'
                : '密钥仅加密存储在服务端，保存后永不回显。'"
            />
          </div>
          <p v-if="editing" class="full-row-field">
            修改接口类型、Base URL 或密钥会停用该服务商下的
            {{ current?.models.length }}
            个模型并重置测试结果，需逐一重新测试通过后启用。
          </p>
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
        <button type="button" class="btn" :disabled="busy" @click="close">取消</button>
        <button
          type="submit"
          form="ai-admin-dialog-form"
          class="btn btn-blue"
          :disabled="busy || (usePreset && (!preset || !form.apiKey.trim()))"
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
.provider-tabs, .provider-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.provider-tabs button, .provider-grid button {
  padding: 10px 6px;
  border: 1px solid var(--line);
  border-radius: 8px;
  color: var(--ink);
  background: var(--bg);
  cursor: pointer;
}
.provider-tabs button[aria-selected=true], .provider-grid button[aria-pressed=true] {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: var(--accent);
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
[role='alert'],
.failed {
  color: var(--warn);
}
button:not(.btn):not([role='switch']):not(.r-select-trigger) {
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
label {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.config-form {
  gap: 16px;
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
