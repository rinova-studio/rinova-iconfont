<script setup lang="ts">
import {
  updateIconSourceSchema,
  type AdminIconifyCatalogItem,
  type IconSourceItem,
} from '@rinova/shared';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { sourcesApi } from '../../api/sources';
import { useRuntimeStore } from '../../stores/runtime';
import { useToastStore } from '../../stores/toast';
import { formatDateTime } from '../../utils/format';
import {
  describeSourceErrorDetails,
  describeSourceSync,
  lastSyncStatusLabel,
  mapSourceError,
  sourceFieldLabel,
  sourceKindLabel,
  sourceKindShortLabel,
  type MappedSourceError,
} from '../../utils/sources';
import RButton from '../base/RButton.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import RTag from '../base/RTag.vue';
import AddSourceModal from './AddSourceModal.vue';
import SourceSyncControls from './SourceSyncControls.vue';

const toast = useToastStore();
const runtime = useRuntimeStore();

const sources = ref<IconSourceItem[]>([]);
const sourcesLoading = ref(true);
const sourcesError = ref<MappedSourceError | null>(null);
const busySourceId = ref<string | null>(null);
const refreshToken = ref(0);

const renameOpen = ref(false);
const renameTarget = ref<IconSourceItem | null>(null);
const renameName = ref('');
const renameFieldError = ref('');
const renameBusy = ref(false);
const renameSubmitError = ref('');
const renameDetails = ref<string[]>([]);

const addOpen = ref(false);

const catalogItems = ref<AdminIconifyCatalogItem[]>([]);
const catalogQuery = ref('');
const catalogLoading = ref(true);
const catalogLoaded = ref(false);
const catalogTotal = ref(0);
const catalogError = ref<MappedSourceError | null>(null);
const enablingPrefix = ref<string | null>(null);
const catalogItemErrors = ref<Record<string, string>>({});
let catalogSeq = 0;
let catalogTimer: ReturnType<typeof setTimeout> | undefined;

function upsertSource(source: IconSourceItem): void {
  const index = sources.value.findIndex((item) => item.id === source.id);
  if (index >= 0) {
    sources.value[index] = source;
  } else {
    sources.value = [source, ...sources.value];
  }
}

async function loadSources(): Promise<void> {
  sourcesLoading.value = true;
  sourcesError.value = null;
  try {
    const response = await sourcesApi.adminList();
    sources.value = response.sources;
    refreshToken.value += 1;
  } catch (error) {
    sourcesError.value = mapSourceError(error, '加载图标源失败，请稍后重试');
  } finally {
    sourcesLoading.value = false;
  }
}

function offlinePrefix(mapped: MappedSourceError): string {
  if (mapped.kind === 'offline' && !mapped.message.includes('离线模式不可外网同步')) {
    return `离线模式不可外网同步：${mapped.message}`;
  }
  return mapped.message;
}

function refreshSources(): void {
  void loadSources();
}

async function loadCatalog(query?: string): Promise<void> {
  const seq = ++catalogSeq;
  const keyword = query ?? catalogQuery.value;
  catalogLoading.value = true;
  catalogError.value = null;
  try {
    const response = await sourcesApi.adminCatalog(keyword);
    if (seq !== catalogSeq) {
      return;
    }
    catalogItems.value = response.items;
    catalogTotal.value = response.total;
    catalogItemErrors.value = {};
    catalogLoaded.value = true;
  } catch (error) {
    if (seq !== catalogSeq) {
      return;
    }
    catalogError.value = mapSourceError(error, '加载 Iconify 目录失败，请稍后重试');
    catalogItems.value = [];
    catalogTotal.value = 0;
    catalogLoaded.value = true;
  } finally {
    if (seq === catalogSeq) {
      catalogLoading.value = false;
    }
  }
}

function submitCatalogSearch(): void {
  if (catalogTimer) {
    clearTimeout(catalogTimer);
    catalogTimer = undefined;
  }
  void loadCatalog(catalogQuery.value);
}

function retryCatalog(): void {
  void loadCatalog(catalogQuery.value);
}

watch(catalogQuery, (value) => {
  if (catalogTimer) {
    clearTimeout(catalogTimer);
  }
  catalogTimer = setTimeout(() => {
    catalogTimer = undefined;
    void loadCatalog(value);
  }, 350);
});

async function patchSource(
  source: IconSourceItem,
  input: { name?: string; enabled?: boolean; isDefaultScope?: boolean },
  successMessage: string,
): Promise<void> {
  if (busySourceId.value) {
    return;
  }
  busySourceId.value = source.id;
  try {
    const response = await sourcesApi.adminUpdateSource(source.id, input);
    upsertSource(response.source);
    toast.show(successMessage);
  } catch (error) {
    const mapped = mapSourceError(error, '更新图标源失败，请稍后重试');
    const details = describeSourceErrorDetails(mapped.details);
    toast.show(
      details.length > 0 ? `${offlinePrefix(mapped)}（${details.join('；')}）` : offlinePrefix(mapped),
      'danger',
    );
  } finally {
    busySourceId.value = null;
  }
}

function toggleEnabled(source: IconSourceItem): void {
  const next = !source.enabled;
  const message = next
    ? `已启用图标源「${source.name}」`
    : source.isDefaultScope
      ? `已停用图标源「${source.name}」，并移出团队默认搜索范围`
      : `已停用图标源「${source.name}」`;
  void patchSource(source, { enabled: next }, message);
}

function toggleDefaultScope(source: IconSourceItem): void {
  if (!source.enabled) {
    toast.show('请先启用来源再设为团队默认范围', 'danger');
    return;
  }
  const next = !source.isDefaultScope;
  void patchSource(
    source,
    { isDefaultScope: next },
    next
      ? `已将「${source.name}」设为团队默认搜索范围`
      : `已将「${source.name}」移出团队默认搜索范围`,
  );
}

function openRename(source: IconSourceItem): void {
  renameTarget.value = source;
  renameName.value = source.name;
  renameFieldError.value = '';
  renameSubmitError.value = '';
  renameDetails.value = [];
  renameOpen.value = true;
}

function closeRename(): void {
  if (renameBusy.value) {
    return;
  }
  renameOpen.value = false;
}

async function submitRename(): Promise<void> {
  const target = renameTarget.value;
  if (!target || renameBusy.value) {
    return;
  }
  renameFieldError.value = '';
  renameSubmitError.value = '';
  renameDetails.value = [];
  const trimmed = renameName.value.trim();
  const parsed = updateIconSourceSchema.safeParse({ name: trimmed });
  if (!parsed.success) {
    renameFieldError.value = parsed.error.issues[0]?.message ?? '请检查来源名称';
    return;
  }
  if (!trimmed) {
    renameFieldError.value = '请填写来源名称';
    return;
  }
  renameBusy.value = true;
  try {
    const response = await sourcesApi.adminUpdateSource(target.id, { name: trimmed });
    upsertSource(response.source);
    renameOpen.value = false;
    toast.show(`图标源已改名为「${response.source.name}」`);
  } catch (error) {
    const mapped = mapSourceError(error, '改名失败，请稍后重试');
    renameSubmitError.value = mapped.message;
    renameDetails.value = describeSourceErrorDetails(mapped.details);
  } finally {
    renameBusy.value = false;
  }
}

async function enableIconify(item: AdminIconifyCatalogItem): Promise<void> {
  if (enablingPrefix.value || !item.canEnable || item.enabled) {
    return;
  }
  enablingPrefix.value = item.prefix;
  const nextErrors = { ...catalogItemErrors.value };
  delete nextErrors[item.prefix];
  catalogItemErrors.value = nextErrors;
  try {
    const response = await sourcesApi.adminEnableIconify(item.prefix);
    const index = catalogItems.value.findIndex((entry) => entry.prefix === item.prefix);
    if (index >= 0) {
      catalogItems.value[index] = {
        ...catalogItems.value[index]!,
        sourceId: response.source.id,
        enabled: response.source.enabled,
        localSynced: response.source.localSynced,
        activeSnapshotVer: response.source.activeSnapshotVer,
      };
    }
    upsertSource(response.source);
    toast.show(`已启用 Iconify 图标集「${response.source.name}」`);
    void loadSources();
  } catch (error) {
    const mapped = mapSourceError(error, '启用图标集失败，请稍后重试');
    const details = describeSourceErrorDetails(mapped.details);
    const message = details.length > 0 ? `${offlinePrefix(mapped)}（${details.join('；')}）` : offlinePrefix(mapped);
    catalogItemErrors.value = { ...catalogItemErrors.value, [item.prefix]: message };
    if (mapped.details && typeof mapped.details === 'object' && !Array.isArray(mapped.details)) {
      const missing = (mapped.details as { missingFields?: unknown }).missingFields;
      if (Array.isArray(missing)) {
        const index = catalogItems.value.findIndex((entry) => entry.prefix === item.prefix);
        if (index >= 0) {
          catalogItems.value[index] = {
            ...catalogItems.value[index]!,
            missingFields: missing.filter((field): field is string => typeof field === 'string'),
            canEnable: false,
          };
        }
      }
    }
    if (error instanceof ApiError) {
      toast.show(offlinePrefix(mapped), 'danger');
    } else {
      toast.show(message, 'danger');
    }
  } finally {
    enablingPrefix.value = null;
  }
}

function onSourceCreated(source: IconSourceItem): void {
  addOpen.value = false;
  if (source.kind === 'iconify') {
    const index = catalogItems.value.findIndex((entry) => entry.prefix === source.config.prefix);
    if (index >= 0) {
      catalogItems.value[index] = {
        ...catalogItems.value[index]!,
        sourceId: source.id,
        enabled: source.enabled,
        localSynced: source.localSynced,
        activeSnapshotVer: source.activeSnapshotVer,
      };
    }
  }
  upsertSource(source);
  toast.show(`已添加图标源「${source.name}」`);
  void loadSources();
}

function missingFieldSummary(item: AdminIconifyCatalogItem): string {
  return item.missingFields.map(sourceFieldLabel).join('、');
}

onMounted(() => {
  void loadSources();
  void loadCatalog('');
});

onBeforeUnmount(() => {
  catalogSeq += 1;
  if (catalogTimer) {
    clearTimeout(catalogTimer);
    catalogTimer = undefined;
  }
});
</script>

<template>
  <section class="admin-sources">
    <div class="section-bar">
      <div>
        <div class="mono mast-index">ICON SOURCES · R16 / R17 / R18</div>
        <h3 class="section-heading">已接入图标源</h3>
      </div>
      <div class="section-actions">
        <RButton size="sm" :disabled="sourcesLoading" @click="loadSources">
          {{ sourcesLoading ? 'LOADING...' : '刷新列表' }}
        </RButton>
        <RButton size="sm" variant="primary" @click="addOpen = true">
          + 添加自定义源
        </RButton>
      </div>
    </div>
    <p class="field-hint section-hint">
      停用来源会停止后续搜索与导入，并自动移出团队默认搜索范围；已导入图标、来源记录与历史版本不受影响。团队默认搜索范围仅能包含已启用的来源。
    </p>
    <div v-if="runtime.offlineMode" class="offline-notice" role="status">
      离线模式已开启：离线模式不可外网同步，目录查询、自定义在线 URL 校验、Iconify 手动同步与定时更新均不可用；本地库与已同步副本仍可搜索、导入、发布。
    </div>

    <div v-if="sourcesError" class="form-error inline-error" role="alert">
      <span>
        {{ sourcesError.message }}
        <template v-if="sourcesError.kind === 'forbidden'">（需要管理员权限）</template>
        <template v-else-if="sourcesError.kind === 'maintenance'">（站点恢复中）</template>
      </span>
      <RButton size="sm" @click="loadSources">重试</RButton>
    </div>
    <div v-else-if="sourcesLoading && sources.length === 0" class="empty-box mono">
      LOADING SOURCES...
    </div>
    <div v-else-if="sources.length === 0" class="empty-box">
      尚未接入任何图标源。可从下方 Iconify 目录启用图标集，或添加自定义在线 URL / 本地 JSON / 本地 ZIP。
    </div>
    <ul v-else class="source-admin-list">
      <li
        v-for="source in sources"
        :key="source.id"
        class="source-admin-row"
        :data-source-id="source.id"
        :data-source-kind="source.kind"
      >
        <div class="source-main">
          <div class="source-title-line">
            <span class="source-name">{{ source.name }}</span>
            <RTag variant="default">{{ sourceKindShortLabel(source.kind) }}</RTag>
            <RTag :variant="source.enabled ? 'mint' : 'danger'">
              {{ source.enabled ? '已启用' : '已停用' }}
            </RTag>
            <RTag v-if="source.isDefaultScope" variant="blue">团队默认范围</RTag>
            <span class="mono mast-index">{{ source.code }}</span>
          </div>
          <div class="source-meta mono mast-index">
            {{ sourceKindLabel(source.kind) }} · {{ describeSourceSync(source) }} · 最后同步
            {{ lastSyncStatusLabel(source.lastSyncStatus) }}
            <template v-if="source.lastSyncAt">于 {{ formatDateTime(source.lastSyncAt) }}</template>
            <template v-if="source.lastSyncError"> · 失败原因：{{ source.lastSyncError }}</template>
          </div>
          <div class="source-license-line mono mast-index">
            作者 {{ source.author || '—' }} · 许可 {{ source.license || '未声明' }}
            <template v-if="source.licenseUrl">
              · <a class="text-link" :href="source.licenseUrl" target="_blank" rel="noopener noreferrer">许可链接</a>
            </template>
          </div>
          <SourceSyncControls
            v-if="source.kind === 'iconify'"
            :source="source"
            :offline-mode="runtime.offlineMode"
            :refresh-token="refreshToken"
            @updated="upsertSource"
            @refresh="refreshSources"
          />
        </div>
        <div class="source-actions">
          <RButton
            size="sm"
            :variant="source.enabled ? 'default' : 'primary'"
            :disabled="busySourceId !== null"
            @click="toggleEnabled(source)"
          >
            {{ busySourceId === source.id ? 'SAVING...' : source.enabled ? '停用' : '启用' }}
          </RButton>
          <RButton
            size="sm"
            :disabled="busySourceId !== null || !source.enabled"
            :title="source.enabled ? '' : '需先启用来源后才能设为团队默认范围'"
            @click="toggleDefaultScope(source)"
          >
            {{ source.isDefaultScope ? '移出团队默认' : '设为团队默认' }}
          </RButton>
          <RButton
            size="sm"
            :disabled="busySourceId !== null"
            @click="openRename(source)"
          >
            改名
          </RButton>
        </div>
      </li>
    </ul>

    <section class="catalog-section">
      <div class="section-bar">
        <div>
          <div class="mono mast-index">ICONIFY CATALOG · R05</div>
          <h3 class="section-heading">Iconify 图标集目录</h3>
        </div>
      </div>
      <p class="field-hint section-hint">
        在 Iconify 目录中按前缀或名称查找图标集，核对作者与许可后按集启用；启用仅写入元数据，不会自动下载整集。请在下方已接入来源中对 Iconify 图标集执行「同步到本地」或配置单集定时同步。
      </p>

      <form class="catalog-search" novalidate @submit.prevent="submitCatalogSearch">
        <input
          v-model="catalogQuery"
          class="input catalog-input"
          type="search"
          placeholder="搜索 Iconify 图标集前缀或名称，例如 lucide、mdi、tabler..."
          aria-label="搜索 Iconify 目录"
          autocomplete="off"
        />
        <RButton type="submit" variant="primary" :disabled="catalogLoading">
          {{ catalogLoading ? 'LOADING...' : '查询目录' }}
        </RButton>
      </form>

      <div v-if="catalogError" class="form-error inline-error" role="alert">
        <span>
          <template v-if="catalogError.kind === 'offline'">离线模式不可外网同步：</template>
          <template v-else-if="catalogError.kind === 'maintenance'">站点维护中：</template>
          {{ catalogError.message }}
        </span>
        <RButton size="sm" :disabled="catalogLoading" @click="retryCatalog">重试</RButton>
      </div>
      <div v-else-if="catalogLoading && catalogItems.length === 0" class="empty-box mono">
        LOADING ICONIFY CATALOG...
      </div>
      <div
        v-else-if="catalogLoaded && catalogItems.length === 0"
        class="empty-box"
      >
        <template v-if="catalogQuery.trim()">
          未找到匹配「{{ catalogQuery.trim() }}」的 Iconify 图标集，请更换关键词后重试。
        </template>
        <template v-else>Iconify 目录暂无可用图标集。</template>
      </div>
      <template v-else>
        <div class="catalog-meta mono mast-index">
          共 {{ catalogTotal }} 个图标集
          <template v-if="catalogLoading"> · 正在刷新...</template>
        </div>
        <ul class="catalog-list">
          <li v-for="item in catalogItems" :key="item.prefix" class="catalog-row">
            <div class="catalog-main">
              <div class="catalog-title-line">
                <span class="mono catalog-prefix">{{ item.prefix }}</span>
                <strong class="catalog-name">{{ item.name }}</strong>
                <RTag v-if="item.enabled" variant="mint">已启用</RTag>
                <RTag v-else-if="item.sourceId" variant="default">已停用</RTag>
                <RTag v-if="item.localSynced" variant="blue">本地已同步</RTag>
                <span class="mono mast-index">{{ item.total }} 个图标</span>
              </div>
              <div class="catalog-meta-line mono mast-index">
                作者
                <a
                  v-if="item.authorUrl"
                  class="text-link"
                  :href="item.authorUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ item.authorName || item.authorUrl }}
                </a>
                <span v-else>{{ item.authorName || '—' }}</span>
                · 许可
                <a
                  v-if="item.licenseUrl"
                  class="text-link"
                  :href="item.licenseUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ item.licenseTitle || item.licenseSpdx || '查看许可' }}
                </a>
                <span v-else>{{ item.licenseTitle || item.licenseSpdx || '未声明' }}</span>
                <template v-if="item.category"> · 分类 {{ item.category }}</template>
              </div>
              <div v-if="item.missingFields.length > 0" class="missing-line">
                缺少必要元数据：{{ missingFieldSummary(item) }}（补齐前不能启用）
              </div>
              <div
                v-if="catalogItemErrors[item.prefix]"
                class="catalog-item-error"
                role="alert"
              >
                {{ catalogItemErrors[item.prefix] }}
              </div>
            </div>
            <div class="catalog-actions">
              <RButton
                v-if="item.enabled"
                size="sm"
                disabled
              >
                已启用
              </RButton>
              <RButton
                v-else
                size="sm"
                variant="primary"
                :disabled="!item.canEnable || enablingPrefix !== null"
                @click="enableIconify(item)"
              >
                {{
                  enablingPrefix === item.prefix
                    ? 'ENABLING...'
                    : item.canEnable
                      ? '启用图标集'
                      : '缺少元数据'
                }}
              </RButton>
            </div>
          </li>
        </ul>
      </template>
    </section>

    <AddSourceModal
      :open="addOpen"
      @close="addOpen = false"
      @created="onSourceCreated"
    />

    <RModal :open="renameOpen" title="修改来源名称" size="sm" @close="closeRename">
      <form class="modal-form" novalidate @submit.prevent="submitRename">
        <RInput
          v-model="renameName"
          label="来源名称（最多 80 个字符）"
          placeholder="输入新的来源名称"
          autocomplete="off"
          :disabled="renameBusy"
          :error="renameFieldError"
        />
        <p class="field-hint">
          仅修改展示名称，来源标识、已导入图标的来源记录与历史版本保持不变。
        </p>
        <div v-if="renameSubmitError" class="form-error" role="alert">
          <div>{{ renameSubmitError }}</div>
          <ul v-if="renameDetails.length > 0" class="detail-list">
            <li v-for="(line, index) in renameDetails" :key="index">{{ line }}</li>
          </ul>
        </div>
      </form>
      <template #footer>
        <RButton :disabled="renameBusy" @click="closeRename">取消</RButton>
        <RButton variant="primary" :disabled="renameBusy" @click="submitRename">
          {{ renameBusy ? 'SAVING...' : '保存名称' }}
        </RButton>
      </template>
    </RModal>
  </section>
</template>

<style scoped>
.admin-sources {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.section-bar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.section-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.section-heading {
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-top: 2px;
}

.section-hint {
  line-height: 1.6;
  margin-bottom: 6px;
}

.offline-notice {
  border: 1px solid var(--warn);
  border-left-width: 4px;
  background: var(--bg-3);
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-2);
}

.inline-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.empty-box {
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 28px 16px;
  text-align: center;
  color: var(--ink-2);
}

.source-admin-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
}

.source-admin-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}

.source-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}

.source-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.source-name {
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.source-meta,
.source-license-line {
  line-height: 1.5;
  word-break: break-word;
}

.source-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.text-link {
  color: var(--klein);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.catalog-section {
  margin-top: 20px;
  border: 1px solid var(--line);
  background: var(--bg-2);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.catalog-search {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.catalog-input {
  flex: 1;
  min-width: 220px;
}

.catalog-meta {
  font-size: 10.5px;
}

.catalog-list {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
  max-height: 560px;
  overflow-y: auto;
}

.catalog-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
}

.catalog-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}

.catalog-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.catalog-prefix {
  font-size: 11.5px;
  color: var(--klein);
  border: 1px solid var(--klein);
  padding: 1px 5px;
}

.catalog-name {
  font-size: 15px;
  letter-spacing: -0.01em;
}

.catalog-meta-line {
  line-height: 1.5;
  word-break: break-word;
}

.missing-line {
  font-size: 11.5px;
  color: var(--warn);
}

.catalog-item-error {
  border: 1px solid var(--danger);
  border-left-width: 3px;
  padding: 6px 8px;
  font-size: 11.5px;
  color: var(--danger);
  background: var(--bg-2);
  line-height: 1.5;
}

.catalog-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.detail-list {
  margin-top: 6px;
  padding-left: 16px;
  list-style: disc;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11.5px;
  line-height: 1.5;
}

@media (max-width: 640px) {
  .catalog-input {
    width: 100%;
  }
}
</style>
