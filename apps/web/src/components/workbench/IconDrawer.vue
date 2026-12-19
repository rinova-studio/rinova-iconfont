<script setup lang="ts">
import {
  DEFAULT_TRANSFORM,
  iconSlugSchema,
  type GroupItem,
  type IconItem,
  type IconMode,
  type IconTransform,
  type ProjectSummary,
  type SlugHistoryInfo,
  type UpdateIconInput,
} from '@rinova/shared';
import { computed, reactive, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { saveBlob } from '../../utils/download';
import { toFriendlyErrorMessage } from '../../utils/error-messages';
import { formatDateTime, formatUnicode } from '../../utils/format';
import {
  getDrawerPreview,
  isDefaultTransform,
  isSameTransform,
} from '../../utils/preview';
import { parseKeywordsInput } from '../../utils/svg';
import RButton from '../base/RButton.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RDrawer from '../base/RDrawer.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import RSelect, { type SelectOption } from '../base/RSelect.vue';
import RSlider from '../base/RSlider.vue';
import RTag from '../base/RTag.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = defineProps<{
  open: boolean;
  projectId: string;
  iconId: string | null;
  project: ProjectSummary | null;
  groups: GroupItem[];
}>();

const emit = defineEmits<{
  close: [];
  updated: [icon: IconItem];
  deleted: [iconId: string];
}>();

const toast = useToastStore();

const icon = ref<IconItem | null>(null);
const loading = ref(false);
const loadError = ref('');
const activeView = ref<'font' | 'original'>('font');
const showGuides = ref(true);
const activeTab = ref<'transform' | 'props'>('transform');

const form = reactive({
  slug: '',
  displayName: '',
  keywordsInput: '',
  groupId: '',
});
const fieldErrors = reactive({
  slug: '',
  displayName: '',
  keywords: '',
  general: '',
});

const draftTransform = ref<IconTransform>({ ...DEFAULT_TRANSFORM });
const saving = ref(false);
const modeBusy = ref(false);
const historyReuse = ref<SlugHistoryInfo | null>(null);
const confirmHistoryReuse = ref(false);

const monoPreview = ref<string | null>(null);
const monoPreviewLoading = ref(false);
const monoError = ref('');

const deleteOpen = ref(false);
const deleteBusy = ref(false);

const unsavedConfirmOpen = ref(false);
const pendingCloseAction = ref<'close' | { switchToId: string } | null>(null);

const replaceInput = ref<HTMLInputElement | null>(null);
const replaceBusy = ref(false);
const replaceError = ref('');

const downloading = ref<'adjusted' | 'original' | null>(null);

let loadSeq = 0;

const groupOptions = computed<SelectOption[]>(() => [
  { value: '', label: '未分组' },
  ...props.groups.map((group) => ({ value: group.id, label: group.name })),
]);

const editable = computed(() => Boolean(icon.value) && props.project?.status === 'active');
const prefix = computed(() => props.project?.fontConfig.prefix ?? 'icon-');
const baseClass = computed(() => props.project?.fontConfig.baseClass ?? 'iconfont');
const drawerTitle = computed(() =>
  icon.value ? icon.value.displayName || icon.value.slug : '图标详情',
);

const transformDirty = computed(() =>
  icon.value ? !isSameTransform(draftTransform.value, icon.value.transform) : false,
);
const formDirty = computed(() => {
  if (!icon.value) {
    return false;
  }
  return (
    form.slug.trim() !== icon.value.slug ||
    form.displayName.trim() !== icon.value.displayName ||
    JSON.stringify(parseKeywordsInput(form.keywordsInput)) !==
      JSON.stringify(icon.value.keywords) ||
    (form.groupId || null) !== icon.value.groupId
  );
});
const hasUnsavedChanges = computed(() => transformDirty.value || formDirty.value);

const preview = computed(() =>
  icon.value ? getDrawerPreview(icon.value, draftTransform.value, activeView.value) : null,
);

const monoNeedsConfirm = computed(() => {
  if (!icon.value || !icon.value.isMulticolor) {
    return false;
  }
  return !icon.value.monochromeSvg || icon.value.monochromeStale;
});

function syncFromIcon(next: IconItem): void {
  icon.value = next;
  form.slug = next.slug;
  form.displayName = next.displayName;
  form.keywordsInput = next.keywords.join(', ');
  form.groupId = next.groupId ?? '';
  draftTransform.value = { ...DEFAULT_TRANSFORM, ...next.transform };
  fieldErrors.slug = '';
  fieldErrors.displayName = '';
  fieldErrors.keywords = '';
  fieldErrors.general = '';
  historyReuse.value = null;
  confirmHistoryReuse.value = false;
  monoPreview.value = null;
  monoError.value = '';
  replaceError.value = '';
}

async function fetchIcon(id: string): Promise<void> {
  const seq = ++loadSeq;
  loading.value = true;
  loadError.value = '';
  try {
    const res = await projectsApi.getIcon(props.projectId, id);
    if (seq !== loadSeq) {
      return;
    }
    syncFromIcon(res.icon);
  } catch (error) {
    if (seq !== loadSeq) {
      return;
    }
    loadError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '加载图标详情失败')
        : '加载图标详情失败';
  } finally {
    if (seq === loadSeq) {
      loading.value = false;
    }
  }
}

watch(
  () => [props.open, props.iconId] as const,
  ([open, id], prev) => {
    const prevOpen = prev?.[0];
    const prevId = prev?.[1];
    if (!open || !id) {
      return;
    }
    if (prevOpen && prevId && prevId !== id && hasUnsavedChanges.value) {
      pendingCloseAction.value = { switchToId: id };
      unsavedConfirmOpen.value = true;
      return;
    }
    activeView.value = 'font';
    activeTab.value = 'transform';
    void fetchIcon(id);
  },
  { immediate: true },
);

function requestClose(): void {
  if (hasUnsavedChanges.value && editable.value) {
    pendingCloseAction.value = 'close';
    unsavedConfirmOpen.value = true;
    return;
  }
  emit('close');
}

function proceedPendingAction(): void {
  const action = pendingCloseAction.value;
  pendingCloseAction.value = null;
  unsavedConfirmOpen.value = false;
  if (action === 'close') {
    emit('close');
  } else if (action && 'switchToId' in action) {
    void fetchIcon(action.switchToId);
  }
}

function discardAndProceed(): void {
  if (icon.value) {
    syncFromIcon(icon.value);
  }
  proceedPendingAction();
}

async function saveAndProceed(): Promise<void> {
  const ok = await saveAllChanges();
  if (ok) {
    proceedPendingAction();
  }
}

function nudge(dx: number, dy: number): void {
  if (!editable.value) {
    return;
  }
  draftTransform.value = {
    ...draftTransform.value,
    offsetX: Math.max(-50, Math.min(50, draftTransform.value.offsetX + dx)),
    offsetY: Math.max(-50, Math.min(50, draftTransform.value.offsetY + dy)),
  };
}

function centerX(): void {
  if (!editable.value) {
    return;
  }
  draftTransform.value = { ...draftTransform.value, offsetX: 0 };
}

function centerY(): void {
  if (!editable.value) {
    return;
  }
  draftTransform.value = { ...draftTransform.value, offsetY: 0 };
}

function rotate90(): void {
  if (!editable.value) {
    return;
  }
  const nextRotate = (((draftTransform.value.rotate + 90) % 360) as 0 | 90 | 180 | 270);
  draftTransform.value = { ...draftTransform.value, rotate: nextRotate };
}

function flipHorizontal(): void {
  if (!editable.value) {
    return;
  }
  draftTransform.value = { ...draftTransform.value, flipH: !draftTransform.value.flipH };
}

function resetDraftTransform(): void {
  if (!editable.value) {
    return;
  }
  draftTransform.value = { ...DEFAULT_TRANSFORM };
}

async function saveAllChanges(): Promise<boolean> {
  const current = icon.value;
  if (!current || !editable.value) {
    return false;
  }
  fieldErrors.slug = '';
  fieldErrors.displayName = '';
  fieldErrors.keywords = '';
  fieldErrors.general = '';

  const slugTrimmed = form.slug.trim();
  const slugParsed = iconSlugSchema.safeParse(slugTrimmed);
  if (!slugParsed.success) {
    fieldErrors.slug = slugParsed.error.issues[0]?.message ?? '英文标识不合法';
    activeTab.value = 'props';
    return false;
  }

  saving.value = true;
  let latestIcon = current;
  try {
    if (formDirty.value) {
      const payload: UpdateIconInput = {
        expectedVersion: latestIcon.version,
        slug: slugParsed.data,
        displayName: form.displayName.trim(),
        keywords: parseKeywordsInput(form.keywordsInput),
        groupId: form.groupId || null,
        confirmHistoryReuse: confirmHistoryReuse.value || undefined,
      };
      const metaRes = await projectsApi.updateIcon(props.projectId, latestIcon.id, payload);
      latestIcon = metaRes.icon;
    }

    if (transformDirty.value) {
      const transformRes = await projectsApi.updateTransform(props.projectId, latestIcon.id, {
        expectedVersion: latestIcon.version,
        transform: draftTransform.value,
      });
      latestIcon = transformRes.icon;
    }

    syncFromIcon(latestIcon);
    emit('updated', latestIcon);
    toast.show('已保存更改');
    return true;
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === 'SLUG_HISTORY_CONFIRMATION_REQUIRED') {
        const details = error.details as { history?: SlugHistoryInfo } | undefined;
        historyReuse.value = details?.history ?? null;
        activeTab.value = 'props';
        fieldErrors.slug = '该标识曾被使用，请勾选确认复用后再保存';
      } else if (error.code === 'ICON_SLUG_CONFLICT') {
        activeTab.value = 'props';
        fieldErrors.slug = '英文标识已存在，请更换';
      } else {
        fieldErrors.general = toFriendlyErrorMessage(error.code, error.message, '保存失败');
      }
    } else {
      fieldErrors.general = '保存失败，请稍后重试';
    }
    return false;
  } finally {
    saving.value = false;
  }
}

async function previewMono(): Promise<void> {
  if (!icon.value) {
    return;
  }
  monoPreviewLoading.value = true;
  monoError.value = '';
  try {
    const res = await projectsApi.previewMonochrome(props.projectId, icon.value.id);
    monoPreview.value = res.previewSvg;
  } catch (error) {
    monoError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '生成单色预览失败')
        : '生成单色预览失败';
  } finally {
    monoPreviewLoading.value = false;
  }
}

async function confirmMono(): Promise<void> {
  if (!icon.value || !editable.value) {
    return;
  }
  monoPreviewLoading.value = true;
  monoError.value = '';
  try {
    const res = await projectsApi.confirmMonochrome(props.projectId, icon.value.id, {
      expectedVersion: icon.value.version,
    });
    syncFromIcon(res.icon);
    emit('updated', res.icon);
    toast.show('已转为单色字体图标');
  } catch (error) {
    monoError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '转换失败')
        : '转换失败';
  } finally {
    monoPreviewLoading.value = false;
  }
}

async function switchMode(target: IconMode): Promise<void> {
  if (!icon.value || !editable.value || icon.value.mode === target) {
    return;
  }
  modeBusy.value = true;
  fieldErrors.general = '';
  try {
    const res = await projectsApi.setIconMode(props.projectId, icon.value.id, {
      expectedVersion: icon.value.version,
      mode: target,
    });
    syncFromIcon(res.icon);
    emit('updated', res.icon);
    toast.show(target === 'font' ? '已切换为字体图标' : '已切换为仅 SVG');
  } catch (error) {
    fieldErrors.general =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '切换输出模式失败')
        : '切换输出模式失败';
  } finally {
    modeBusy.value = false;
  }
}

async function onReplaceFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !icon.value || !editable.value) {
    return;
  }
  replaceBusy.value = true;
  replaceError.value = '';
  try {
    const svg = await file.text();
    const res = await projectsApi.replaceIcon(props.projectId, icon.value.id, {
      expectedVersion: icon.value.version,
      svg,
      fileName: file.name,
    });
    syncFromIcon(res.icon);
    emit('updated', res.icon);
    toast.show('已替换 SVG 图形');
  } catch (error) {
    replaceError.value =
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '替换图形失败')
        : '替换图形失败';
  } finally {
    replaceBusy.value = false;
  }
}

async function downloadSvg(variant: 'adjusted' | 'original'): Promise<void> {
  if (!icon.value) {
    return;
  }
  downloading.value = variant;
  try {
    const res = await projectsApi.downloadIconSvg(props.projectId, icon.value.id, variant);
    const suffix = variant === 'original' ? '-original' : '';
    saveBlob(res.blob, res.filename ?? `${icon.value.slug}${suffix}.svg`);
    toast.show(`已下载 ${icon.value.slug}${suffix}.svg`);
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '下载 SVG 失败')
        : '下载 SVG 失败',
      'danger',
    );
  } finally {
    downloading.value = null;
  }
}

async function copyCode(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.show(`已复制 ${label}`);
  } catch {
    toast.show('复制失败，请手动复制', 'danger');
  }
}

async function confirmDelete(): Promise<void> {
  if (!icon.value || !editable.value) {
    return;
  }
  deleteBusy.value = true;
  try {
    const deletedId = icon.value.id;
    await projectsApi.deleteIcon(props.projectId, deletedId, icon.value.version);
    deleteOpen.value = false;
    toast.show('已删除图标');
    emit('deleted', deletedId);
    emit('close');
  } catch (error) {
    toast.show(
      error instanceof ApiError
        ? toFriendlyErrorMessage(error.code, error.message, '删除图标失败')
        : '删除图标失败',
      'danger',
    );
  } finally {
    deleteBusy.value = false;
  }
}
</script>

<template>
  <RDrawer :open="open" :title="drawerTitle" width="460px" @close="requestClose">
    <template #title-extra>
      <RTag v-if="hasUnsavedChanges && editable" variant="amber">未保存修改</RTag>
    </template>

    <div v-if="loading" class="state-center mono">加载中…</div>
    <div v-else-if="loadError" class="form-error">{{ loadError }}</div>

    <template v-else-if="icon && preview">
      <!-- Top view switch & guides -->
      <div class="stage-bar">
        <div class="seg-filter">
          <button
            type="button"
            class="seg-btn seg-xs"
            :class="{ active: activeView === 'font' }"
            @click="activeView = 'font'"
          >
            调整后 / 字体
          </button>
          <button
            type="button"
            class="seg-btn seg-xs"
            :class="{ active: activeView === 'original' }"
            @click="activeView = 'original'"
          >
            原始 SVG
          </button>
        </div>
        <RCheckbox v-model="showGuides">基准线</RCheckbox>
      </div>

      <!-- 176px Optical Stage -->
      <div class="optical-stage" :class="{ guides: showGuides }">
        <div class="optical-glyph">
          <SvgGlyph :svg="preview.svg" :preserve-color="preview.preserveColor" />
        </div>
      </div>

      <!-- Live Component Preview Strip -->
      <div class="live-strip">
        <span class="live-label">组件实景比例</span>
        <div class="live-row">
          <span class="live-btn-primary">
            <span class="live-ico">
              <SvgGlyph :svg="preview.svg" :preserve-color="preview.preserveColor" />
            </span>
            <span>主按钮</span>
          </span>
          <span class="live-btn-plain">
            <span class="live-ico">
              <SvgGlyph :svg="preview.svg" :preserve-color="preview.preserveColor" />
            </span>
            <span>菜单项</span>
          </span>
          <span class="live-btn-sq">
            <span class="live-ico">
              <SvgGlyph :svg="preview.svg" :preserve-color="preview.preserveColor" />
            </span>
          </span>
        </div>
      </div>

      <div v-if="fieldErrors.general" class="form-error">{{ fieldErrors.general }}</div>

      <!-- Lightweight 2-Tab Split -->
      <div class="drawer-tabs">
        <button
          type="button"
          class="d-tab"
          :class="{ active: activeTab === 'transform' }"
          @click="activeTab = 'transform'"
        >
          光学图形微调
        </button>
        <button
          type="button"
          class="d-tab"
          :class="{ active: activeTab === 'props' }"
          @click="activeTab = 'props'"
        >
          基础属性与代码
        </button>
      </div>

      <!-- TAB: Transform & Mode -->
      <div v-if="activeTab === 'transform'" class="tab-content">
        <div class="scale-row">
          <span class="field-label" style="white-space: nowrap">等比缩放</span>
          <RSlider
            v-model="draftTransform.scale"
            :min="60"
            :max="140"
            :step="2"
            unit="%"
            show-readout
            :disabled="!editable"
            aria-label="等比缩放"
            style="flex: 1"
          />
        </div>

        <div class="nudge-grid">
          <RButton size="sm" :disabled="!editable" @click="nudge(0, -2)">↑ 上移</RButton>
          <RButton size="sm" :disabled="!editable" @click="nudge(0, 2)">↓ 下移</RButton>
          <RButton size="sm" :disabled="!editable" @click="nudge(-2, 0)">← 左移</RButton>
          <RButton size="sm" :disabled="!editable" @click="nudge(2, 0)">→ 右移</RButton>
          <RButton size="sm" :disabled="!editable" @click="centerX">水平居中</RButton>
          <RButton size="sm" :disabled="!editable" @click="centerY">垂直居中</RButton>
          <RButton size="sm" :disabled="!editable" @click="rotate90">旋转 90°</RButton>
          <RButton size="sm" :disabled="!editable" @click="flipHorizontal">水平翻转</RButton>
        </div>

        <div class="transform-meta">
          <span class="mono" style="font-size: 11px; color: var(--ink-3)">
            偏移 ({{ draftTransform.offsetX }}%, {{ draftTransform.offsetY }}%) · 旋转 {{ draftTransform.rotate }}°
          </span>
          <RButton
            size="sm"
            :disabled="!editable || isDefaultTransform(draftTransform)"
            @click="resetDraftTransform"
          >
            重置微调参数
          </RButton>
        </div>

        <!-- Output Mode & Multicolor Conversion -->
        <div class="mode-card">
          <div class="mode-head">
            <span class="field-label">输出方式</span>
            <RTag :variant="icon.mode === 'font' ? 'blue' : 'amber'">
              {{ icon.mode === 'font' ? '字体图标 + SVG' : '仅独立 SVG' }}
            </RTag>
          </div>
          <div class="mode-actions">
            <RButton
              size="sm"
              :disabled="!editable || modeBusy || icon.mode === 'font'"
              @click="switchMode('font')"
            >
              作为字体图标
            </RButton>
            <RButton
              size="sm"
              :disabled="!editable || modeBusy || icon.mode === 'svg-only'"
              @click="switchMode('svg-only')"
            >
              改为仅 SVG
            </RButton>
          </div>

          <div v-if="icon.isMulticolor" class="mono-box">
            <p class="field-hint">
              {{
                monoNeedsConfirm
                  ? '检测到多色/渐变图形，若需编译进字体请先预览并确认单色转换。'
                  : '已确认单色版本，可用于字体编译（原始多色 SVG 永久保留）。'
              }}
            </p>
            <div v-if="monoError" class="field-error">{{ monoError }}</div>
            <div v-if="monoPreview" class="mono-preview">
              <SvgGlyph :svg="monoPreview" />
            </div>
            <div style="display: flex; gap: 8px; flex-wrap: wrap">
              <RButton
                size="sm"
                :disabled="!editable || monoPreviewLoading"
                @click="previewMono"
              >
                预览单色效果
              </RButton>
              <RButton
                v-if="monoPreview || monoNeedsConfirm"
                size="sm"
                variant="primary"
                :disabled="!editable || monoPreviewLoading"
                @click="confirmMono"
              >
                确认转为单色字体
              </RButton>
            </div>
          </div>
        </div>
      </div>

      <!-- TAB: Basic Props & Code -->
      <div v-else class="tab-content">
        <RInput
          v-model="form.slug"
          label="英文标识（Slug）"
          :disabled="!editable"
          :error="fieldErrors.slug"
        />

        <div v-if="historyReuse" class="history-check">
          <RCheckbox v-model="confirmHistoryReuse">
            确认复用历史标识「{{ historyReuse.slug }}」（原记录将保留）
          </RCheckbox>
        </div>

        <RInput
          v-model="form.displayName"
          label="显示名称"
          :disabled="!editable"
          placeholder="例如：首页"
        />

        <div class="field">
          <label class="field-label">所属分组</label>
          <RSelect
            v-model="form.groupId"
            :options="groupOptions"
            :disabled="!editable"
            aria-label="所属分组"
          />
        </div>

        <RInput
          v-model="form.keywordsInput"
          label="搜索关键词（逗号分隔）"
          :disabled="!editable"
          placeholder="例如：主页, house, index"
        />

        <!-- Replace SVG -->
        <div class="field">
          <span class="field-label">替换原始图形</span>
          <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">
            <input
              ref="replaceInput"
              type="file"
              accept=".svg,image/svg+xml"
              class="visually-hidden"
              @change="onReplaceFile"
            />
            <RButton
              size="sm"
              :disabled="!editable || replaceBusy"
              @click="replaceInput?.click()"
            >
              {{ replaceBusy ? '替换中…' : '选择新 SVG 替换' }}
            </RButton>
            <RButton
              size="sm"
              :disabled="downloading === 'adjusted'"
              @click="downloadSvg('adjusted')"
            >
              下载调整后 SVG
            </RButton>
            <RButton
              size="sm"
              :disabled="downloading === 'original'"
              @click="downloadSvg('original')"
            >
              下载原始 SVG
            </RButton>
          </div>
          <span v-if="replaceError" class="field-error">{{ replaceError }}</span>
        </div>

        <!-- Reference Snippet -->
        <div class="field">
          <div style="display: flex; align-items: center; justify-content: space-between">
            <span class="field-label">前端引用代码</span>
            <RButton
              size="sm"
              @click="
                copyCode(
                  icon.mode === 'font'
                    ? `<i class=&quot;${baseClass} ${prefix}${icon.slug}&quot;></i>`
                    : `<img src=&quot;./svg/${icon.slug}.svg&quot; alt=&quot;${icon.slug}&quot; />`,
                  '引用代码',
                )
              "
            >
              复制代码
            </RButton>
          </div>
          <pre class="code">{{
            icon.mode === 'font'
              ? `<i class="${baseClass} ${prefix}${icon.slug}"></i>`
              : `<img src="./svg/${icon.slug}.svg" alt="${icon.slug}" />`
          }}</pre>
        </div>

        <!-- Meta & Danger Delete -->
        <div class="meta-box mono">
          <div>Unicode：{{ icon.unicode ? formatUnicode(icon.unicode) : '未分配（仅 SVG）' }}</div>
          <div>来源：{{ icon.sourceMeta.sourceName || '团队自有' }}（{{ icon.sourceMeta.license || '未声明' }}）</div>
          <div>最近修改：{{ icon.updatedByName || '成员' }} · {{ formatDateTime(icon.updatedAt) }}</div>
        </div>

        <div v-if="editable" style="display: flex; justify-content: flex-start">
          <RButton size="sm" variant="danger" @click="deleteOpen = true">删除此图标</RButton>
        </div>
      </div>
    </template>

    <!-- Single Unified Save Button in Footer -->
    <template #footer>
      <RButton @click="requestClose">关闭</RButton>
      <RButton
        v-if="icon && editable"
        variant="primary"
        :disabled="!hasUnsavedChanges || saving"
        @click="saveAllChanges"
      >
        {{ saving ? '保存中…' : '保存更改' }}
      </RButton>
    </template>
  </RDrawer>

  <!-- Unsaved Changes Guard Modal -->
  <RModal
    :open="unsavedConfirmOpen"
    title="尚未保存当前修改"
    size="sm"
    @close="unsavedConfirmOpen = false; pendingCloseAction = null"
  >
    <p style="color: var(--ink-2); line-height: 1.6">
      当前图标有尚未保存的属性或光学微调变更，离开将丢失这些修改。
    </p>
    <template #footer>
      <RButton @click="unsavedConfirmOpen = false; pendingCloseAction = null">返回继续编辑</RButton>
      <RButton variant="danger" @click="discardAndProceed">放弃修改</RButton>
      <RButton variant="primary" :disabled="saving" @click="saveAndProceed">
        {{ saving ? '保存中…' : '保存并继续' }}
      </RButton>
    </template>
  </RModal>

  <!-- Delete Confirm Modal -->
  <RModal :open="deleteOpen" title="删除图标" size="sm" @close="deleteOpen = false">
    <p style="color: var(--ink-2); line-height: 1.6">
      确定从当前草稿删除「<strong>{{ icon?.displayName || icon?.slug }}</strong>」？已分配的 Unicode 将永久保留，不会分配给其他图标。
    </p>
    <template #footer>
      <RButton @click="deleteOpen = false">取消</RButton>
      <RButton variant="danger" :disabled="deleteBusy" @click="confirmDelete">
        {{ deleteBusy ? '删除中…' : '确认删除' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.stage-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.seg-xs {
  padding: 4px 9px;
  font-size: 11px;
}

.guide-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-2);
  cursor: pointer;
}

.optical-stage {
  height: 176px;
  background: var(--bg-vellum);
  border: 1px solid var(--line-strong);
  display: grid;
  place-items: center;
  position: relative;
  overflow: hidden;
}

.optical-stage.guides {
  background-image:
    linear-gradient(to right, rgba(var(--accent-rgb), 0.1) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(var(--accent-rgb), 0.1) 1px, transparent 1px);
  background-size: 22px 22px;
}

.optical-stage.guides::before {
  content: '';
  position: absolute;
  width: 122px;
  height: 122px;
  border: 1px dashed rgba(var(--accent-rgb), 0.32);
  pointer-events: none;
}

.optical-glyph {
  width: 84px;
  height: 84px;
  color: var(--ink);
  transition: transform 0.12s var(--ease);
}

.live-strip {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.live-label {
  font-size: 11px;
  color: var(--ink-3);
  white-space: nowrap;
}

.live-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.live-btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  background: var(--accent);
  color: #ffffff;
  font-size: 11.5px;
}

.live-btn-plain {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  font-size: 11.5px;
}

.live-btn-sq {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
}

.live-ico {
  width: 14px;
  height: 14px;
  display: inline-flex;
}

.drawer-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border-bottom: 1px solid var(--line);
}

.d-tab {
  padding: 9px 0;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-2);
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
}

.d-tab.active {
  color: var(--accent);
  font-weight: 700;
  border-bottom-color: var(--accent);
}

.tab-content {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.scale-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.scale-num {
  min-width: 42px;
  text-align: right;
  font-size: 12px;
  color: var(--ink);
}

.nudge-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.transform-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.mode-card {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mode-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mode-actions {
  display: flex;
  gap: 8px;
}

.mono-box {
  border-top: 1px solid var(--line);
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mono-preview {
  width: 64px;
  height: 64px;
  border: 1px solid var(--line);
  background: var(--bg);
  padding: 10px;
}

.history-check {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--accent);
}

.meta-box {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 10px 12px;
  font-size: 11px;
  color: var(--ink-2);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.state-center {
  padding: 40px;
  text-align: center;
  color: var(--ink-3);
}
</style>
