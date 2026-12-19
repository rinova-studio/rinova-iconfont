<script setup lang="ts">
import {
  fontConfigSchema,
  type FontConfig,
  type FontFormat,
  type IconItem,
  type ProjectSummary,
} from '@rinova/shared';
import { computed, reactive, ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { useToastStore } from '../../stores/toast';
import { buildFontFaceCss } from '../../utils/preview';
import RButton from '../base/RButton.vue';
import RCheckbox from '../base/RCheckbox.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';

const props = defineProps<{
  open: boolean;
  projectId: string;
  project: ProjectSummary | null;
}>();

const emit = defineEmits<{
  close: [];
  saved: [project: ProjectSummary];
}>();

const toast = useToastStore();

const fontFormats: FontFormat[] = ['woff2', 'woff', 'ttf'];
const formatLabels: Record<FontFormat, string> = {
  woff2: 'WOFF2',
  woff: 'WOFF',
  ttf: 'TTF',
};

const form = reactive<FontConfig>({
  fontName: 'iconfont',
  baseClass: 'iconfont',
  prefix: 'icon-',
  fontDir: 'fonts/',
  fileName: 'iconfont',
  formats: ['woff2', 'woff', 'ttf'],
});

const icons = ref<IconItem[]>([]);
const iconsLoading = ref(false);
const iconsError = ref('');
const saving = ref(false);
const submitError = ref('');
const fieldErrors = reactive<Record<string, string>>({});

let iconsRequestSeq = 0;

function clearFieldErrors(): void {
  for (const key of Object.keys(fieldErrors)) {
    delete fieldErrors[key];
  }
}

function assignForm(config: FontConfig): void {
  form.fontName = config.fontName;
  form.baseClass = config.baseClass;
  form.prefix = config.prefix;
  form.fontDir = config.fontDir;
  form.fileName = config.fileName;
  form.formats = [...config.formats];
}

async function fetchAllIcons(): Promise<void> {
  const seq = iconsRequestSeq + 1;
  iconsRequestSeq = seq;
  iconsLoading.value = true;
  iconsError.value = '';
  try {
    const collected: IconItem[] = [];
    let page = 1;
    let totalPages = 1;
    do {
      const response = await projectsApi.listIcons(props.projectId, { page, pageSize: 100 });
      if (seq !== iconsRequestSeq) {
        return;
      }
      collected.push(...response.icons);
      totalPages = response.totalPages;
      page += 1;
    } while (page <= totalPages);
    if (seq === iconsRequestSeq) {
      icons.value = collected;
    }
  } catch (caught) {
    if (seq === iconsRequestSeq) {
      iconsError.value = caught instanceof ApiError ? caught.message : '读取项目图标失败';
      icons.value = [];
    }
  } finally {
    if (seq === iconsRequestSeq) {
      iconsLoading.value = false;
    }
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      return;
    }
    submitError.value = '';
    clearFieldErrors();
    if (props.project) {
      assignForm(props.project.fontConfig);
    }
    void fetchAllIcons();
  },
  { immediate: true },
);

const hasFontIcons = computed(() => {
  if (icons.value.some((icon) => icon.mode === 'font')) {
    return true;
  }
  if (iconsError.value && (props.project?.iconCount ?? 0) > 0) {
    return true;
  }
  return false;
});

const fontIconCount = computed(() => icons.value.filter((icon) => icon.mode === 'font').length);
const sampleIcon = computed(
  () => icons.value.find((icon) => icon.mode === 'font' && icon.unicode !== null) ?? null,
);

const previewConfig = computed<FontConfig>(() => ({
  ...form,
  formats: [...form.formats],
}));

const cssPreview = computed(() =>
  buildFontFaceCss(previewConfig.value, {
    hasFontIcons: hasFontIcons.value,
    sampleSlug: sampleIcon.value?.slug ?? 'home',
    sampleUnicode: sampleIcon.value?.unicode ?? 0xe001,
  }),
);

const parsedForm = computed(() => fontConfigSchema.safeParse(previewConfig.value));

const validationErrors = computed<Record<string, string>>(() => {
  const errors: Record<string, string> = {};
  if (!parsedForm.value.success) {
    for (const issue of parsedForm.value.error.issues) {
      const key = String(issue.path[0] ?? '');
      if (key && !errors[key]) {
        errors[key] = issue.message;
      }
    }
  }
  if (hasFontIcons.value && form.formats.length === 0) {
    errors.formats = '含字体图标时至少选择一种输出字体格式';
  }
  return errors;
});

const canSave = computed(() => !saving.value && Object.keys(validationErrors.value).length === 0);

function toggleFormat(format: FontFormat): void {
  if (form.formats.includes(format)) {
    form.formats = form.formats.filter((item) => item !== format);
  } else {
    form.formats = [...form.formats, format];
  }
}

function formatError(format: FontFormat): boolean {
  return form.formats.includes(format);
}

async function copyCss(): Promise<void> {
  try {
    await navigator.clipboard.writeText(cssPreview.value);
    toast.show('已复制 CSS 示例');
  } catch {
    toast.show('复制失败，请手动选择代码复制', 'danger');
  }
}

function mapServerValidation(details: unknown): boolean {
  if (!Array.isArray(details)) {
    return false;
  }
  let mapped = false;
  for (const issue of details) {
    const path = String((issue as { path?: unknown }).path ?? '');
    const message = String((issue as { message?: unknown }).message ?? '参数不合法');
    if (path && !fieldErrors[path]) {
      fieldErrors[path] = message;
    }
    mapped = true;
  }
  return mapped;
}

async function save(): Promise<void> {
  submitError.value = '';
  clearFieldErrors();
  if (!parsedForm.value.success) {
    for (const [key, message] of Object.entries(validationErrors.value)) {
      fieldErrors[key] = message;
    }
    return;
  }
  if (hasFontIcons.value && form.formats.length === 0) {
    fieldErrors.formats = '含字体图标时至少选择一种输出字体格式';
    return;
  }
  saving.value = true;
  try {
    const response = await projectsApi.updateFontConfig(props.projectId, parsedForm.value.data);
    toast.show('字体生成配置已保存至草稿');
    emit('saved', response.project);
    emit('close');
  } catch (caught) {
    if (caught instanceof ApiError) {
      if (caught.code === 'VALIDATION_ERROR' && mapServerValidation(caught.details)) {
        return;
      }
      submitError.value = caught.message;
    } else {
      submitError.value = '保存配置失败，请稍后重试';
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <RModal :open="open" title="字体生成配置" size="lg" @close="emit('close')">
    <div class="mono font-kicker">
      字体编译配置
      <span v-if="iconsLoading">· 读取图标中…</span>
      <span v-else-if="hasFontIcons">· 字体图标 {{ fontIconCount }} 枚</span>
      <span v-else>· 当前全部为仅 SVG 图标</span>
    </div>

    <div class="grid-2">
      <RInput
        v-model="form.fontName"
        label="字体名称 (font-family)"
        mono
        autocomplete="off"
        :error="fieldErrors.fontName ?? validationErrors.fontName"
      />
      <RInput
        v-model="form.baseClass"
        label="基础 Class"
        mono
        autocomplete="off"
        :error="fieldErrors.baseClass ?? validationErrors.baseClass"
      />
      <RInput
        v-model="form.prefix"
        label="图标 Class 前缀"
        mono
        autocomplete="off"
        :error="fieldErrors.prefix ?? validationErrors.prefix"
      />
      <RInput
        v-model="form.fontDir"
        label="字体相对目录"
        mono
        autocomplete="off"
        placeholder="fonts/"
        :error="fieldErrors.fontDir ?? validationErrors.fontDir"
      />
      <RInput
        v-model="form.fileName"
        label="字体文件名主体"
        mono
        autocomplete="off"
        :error="fieldErrors.fileName ?? validationErrors.fileName"
      />
      <div class="field">
        <span class="field-label">输出字体格式（含字体图标至少选 1 项）</span>
        <div class="format-row" role="group" aria-label="输出字体格式">
          <div v-for="format in fontFormats" :key="format" class="format-option">
            <RCheckbox
              :model-value="formatError(format)"
              :aria-label="formatLabels[format]"
              @update:model-value="toggleFormat(format)"
            >
              <span class="mono">{{ formatLabels[format] }}</span>
            </RCheckbox>
          </div>
        </div>
        <span v-if="fieldErrors.formats || validationErrors.formats" class="field-error" role="alert">
          {{ fieldErrors.formats ?? validationErrors.formats }}
        </span>
        <span v-else class="field-hint">
          字体目录仅允许包内相对路径（如 fonts/、assets/fonts/）；字体名与文件名可分别设置。
        </span>
      </div>
    </div>

    <div v-if="iconsError" class="field-hint font-warn">
      {{ iconsError }}；保存时仍由服务端校验格式与目录。
    </div>
    <div v-else-if="iconsLoading" class="field-hint">正在统计项目字体图标与示例引用…</div>
    <div v-else-if="!hasFontIcons" class="card-box font-note">
      项目当前没有字体图标（或全部为仅 SVG），可不勾选输出格式；发布时不会生成字体文件或字体 CSS。
    </div>

    <div class="font-preview">
      <div class="font-preview-head">
        <span class="mono field-label">LIVE CSS PREVIEW</span>
        <RButton size="sm" @click="copyCss">复制 CSS</RButton>
      </div>
      <pre class="code font-code">{{ cssPreview }}</pre>
      <div v-if="fontIconCount > 0 && sampleIcon" class="field-hint">
        示例使用当前首个字体图标：{{ sampleIcon.displayName || sampleIcon.slug }}（{{ sampleIcon.slug }}）。
      </div>
    </div>

    <div v-if="submitError" class="form-error" role="alert">{{ submitError }}</div>
    <div v-if="!parsedForm.success && Object.keys(fieldErrors).length === 0" class="field-hint">
      修正上方标红项后可保存；字体目录、文件名主体会按服务端规则规范化。
    </div>

    <template #footer>
      <span class="mono font-foot-note">修改配置将随共享草稿保存并递增草稿修订号</span>
      <RButton :disabled="saving" @click="emit('close')">取消</RButton>
      <RButton variant="primary" :disabled="!canSave" @click="save">
        {{ saving ? '保存中…' : '保存配置' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.font-kicker {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}

.format-row {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 34px;
  flex-wrap: wrap;
}

.format-option {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
}

.format-option input {
  accent-color: var(--klein);
}

.font-note {
  font-size: 12px;
  color: var(--ink-2);
  border-left: 4px solid var(--klein);
}

.font-warn {
  color: var(--warn);
}

.font-preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.font-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.font-code {
  margin: 0;
  white-space: pre;
  overflow-x: auto;
  max-height: 220px;
}

.font-foot-note {
  margin-right: auto;
  font-size: 10.5px;
  color: var(--ink-3);
}

:deep(.input) {
  font-family: var(--mono);
}
</style>
