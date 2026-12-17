<script setup lang="ts">
import {
  iconSlugSchema,
  importCommitSchema,
  type GroupItem,
  type IconItem,
  type ImportAnalysis,
} from '@rinova/shared';
import { ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { projectsApi } from '../../api/projects';
import { parseKeywordsInput } from '../../utils/svg';
import RButton from '../base/RButton.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    projectId: string;
    groups: GroupItem[];
    defaultGroupId?: string;
  }>(),
  { defaultGroupId: '' },
);

const emit = defineEmits<{
  close: [];
  imported: [icon: IconItem];
}>();

const activeTab = ref<'file' | 'paste'>('file');
const fileInput = ref<HTMLInputElement | null>(null);
const fileName = ref<string | null>(null);
const rawSvg = ref('');
const fileError = ref('');
const analyzeError = ref('');
const analyzing = ref(false);
const committing = ref(false);
const analysis = ref<ImportAnalysis | null>(null);

const slug = ref('');
const slugError = ref('');
const displayName = ref('');
const displayNameError = ref('');
const keywordsInput = ref('');
const keywordsError = ref('');
const groupId = ref('');
const submitError = ref('');

function clearErrors(): void {
  fileError.value = '';
  analyzeError.value = '';
  slugError.value = '';
  displayNameError.value = '';
  keywordsError.value = '';
  submitError.value = '';
}

function resetDraft(): void {
  fileError.value = '';
  analyzeError.value = '';
  analysis.value = null;
  slug.value = '';
  displayName.value = '';
  keywordsInput.value = '';
  clearErrors();
}

function resetAll(): void {
  activeTab.value = 'file';
  fileName.value = null;
  rawSvg.value = '';
  groupId.value = props.defaultGroupId;
  analyzing.value = false;
  committing.value = false;
  resetDraft();
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      resetAll();
    }
  },
);

function switchTab(tab: 'file' | 'paste'): void {
  if (activeTab.value === tab) {
    return;
  }
  activeTab.value = tab;
  fileName.value = null;
  rawSvg.value = '';
  resetDraft();
}

function pickFile(): void {
  fileInput.value?.click();
}

async function runAnalyze(): Promise<void> {
  analyzeError.value = '';
  submitError.value = '';
  slugError.value = '';
  displayNameError.value = '';
  keywordsError.value = '';
  if (!rawSvg.value.trim()) {
    analyzeError.value = activeTab.value === 'file' ? '请选择要导入的 SVG 文件' : '请粘贴 SVG 源码';
    return;
  }
  analyzing.value = true;
  analysis.value = null;
  try {
    const response = await projectsApi.analyzeImport(props.projectId, {
      svg: rawSvg.value,
      fileName: fileName.value ?? undefined,
    });
    analysis.value = response.analysis;
    slug.value = response.analysis.suggestedSlug ?? '';
    displayName.value = response.analysis.suggestedDisplayName ?? '';
    keywordsInput.value = '';
  } catch (caught) {
    analyzeError.value = caught instanceof ApiError ? caught.message : 'SVG 检查失败，请稍后重试';
  } finally {
    analyzing.value = false;
  }
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) {
    return;
  }
  fileName.value = file.name;
  resetDraft();
  if (file.size > 2_000_000) {
    fileError.value = 'SVG 文件过大，请精简后重试';
    rawSvg.value = '';
    return;
  }
  rawSvg.value = await file.text();
  await runAnalyze();
}

function mapValidationDetails(details: unknown): boolean {
  if (!Array.isArray(details)) {
    return false;
  }
  let mapped = false;
  for (const item of details) {
    const path = String((item as { path?: unknown }).path ?? '');
    const message = String((item as { message?: unknown }).message ?? '参数不合法');
    if (path === 'slug') {
      slugError.value = message;
      mapped = true;
    } else if (path === 'displayName') {
      displayNameError.value = message;
      mapped = true;
    } else if (path === 'keywords') {
      keywordsError.value = message;
      mapped = true;
    }
  }
  return mapped;
}

async function commit(): Promise<void> {
  clearErrors();
  const parsedSlug = iconSlugSchema.safeParse(slug.value);
  if (!parsedSlug.success) {
    slugError.value = parsedSlug.error.issues[0]?.message ?? '英文标识格式不合法';
    return;
  }
  const keywords = parseKeywordsInput(keywordsInput.value);
  const parsed = importCommitSchema.safeParse({
    svg: rawSvg.value,
    slug: parsedSlug.data,
    displayName: displayName.value.trim() || undefined,
    keywords: keywords.length > 0 ? keywords : undefined,
    groupId: groupId.value || undefined,
    fileName: fileName.value ?? undefined,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? '');
      if (key === 'slug') {
        slugError.value = issue.message;
      } else if (key === 'displayName') {
        displayNameError.value = issue.message;
      } else if (key === 'keywords') {
        keywordsError.value = issue.message;
      } else {
        submitError.value = issue.message;
      }
    }
    return;
  }

  committing.value = true;
  try {
    const response = await projectsApi.commitImport(props.projectId, parsed.data);
    emit('imported', response.icon);
    emit('close');
  } catch (caught) {
    if (caught instanceof ApiError) {
      if (caught.code === 'ICON_SLUG_CONFLICT') {
        slugError.value = caught.message;
      } else if (
        caught.code === 'VALIDATION_ERROR' &&
        mapValidationDetails(caught.details)
      ) {
        void 0;
      } else {
        submitError.value = caught.message;
      }
    } else {
      submitError.value = '导入失败，请稍后重试';
    }
  } finally {
    committing.value = false;
  }
}
</script>

<template>
  <RModal :open="open" title="导入本地 SVG" size="lg" @close="emit('close')">
    <div class="import-tabs">
      <RButton
        size="sm"
        :variant="activeTab === 'file' ? 'primary' : 'default'"
        @click="switchTab('file')"
      >
        上传 SVG 文件
      </RButton>
      <RButton
        size="sm"
        :variant="activeTab === 'paste' ? 'primary' : 'default'"
        @click="switchTab('paste')"
      >
        粘贴单枚 SVG 源码
      </RButton>
    </div>

    <template v-if="activeTab === 'file'">
      <input
        ref="fileInput"
        class="visually-hidden"
        type="file"
        accept=".svg,image/svg+xml"
        @change="onFileChange"
      />
      <div class="file-row">
        <RButton :disabled="analyzing" @click="pickFile">
          {{ analyzing ? 'CHECKING...' : '选择 SVG 文件' }}
        </RButton>
        <span class="mono file-name">{{ fileName ?? '仅支持单个 .svg 文件' }}</span>
      </div>
      <div v-if="fileError" class="form-error" role="alert">{{ fileError }}</div>
    </template>

    <template v-else>
      <div class="field">
        <label class="field-label" for="import-svg-source">SVG 源码</label>
        <textarea
          id="import-svg-source"
          v-model="rawSvg"
          class="textarea"
          placeholder="<svg viewBox=&quot;0 0 24 24&quot;>...</svg>"
        ></textarea>
      </div>
      <div class="paste-actions">
        <RButton :disabled="analyzing || !rawSvg.trim()" @click="runAnalyze">
          {{ analyzing ? 'CHECKING...' : '校验并预览' }}
        </RButton>
        <span class="field-hint">每次仅接受一枚完整的 SVG，粘贴多枚时请分次导入。</span>
      </div>
    </template>

    <div v-if="analyzeError" class="form-error" role="alert">
      {{ analyzeError }}
      <span class="analyze-hint">请修改内容后重新检查。</span>
    </div>

    <div v-if="analysis" class="card-box import-preview-card">
      <div class="import-preview">
        <SvgGlyph :svg="analysis.sanitizedSvg" />
      </div>
      <div class="import-fields">
        <div class="mono analyze-note">
          校验通过 · VIEWBOX {{ analysis.viewBox }}
          <template v-if="analysis.suggestedSlug">
            · 已根据文件名建议标识 {{ analysis.suggestedSlug }}
          </template>
        </div>
        <div class="grid-2">
          <RInput
            v-model="slug"
            label="英文标识（必填，唯一）"
            placeholder="例如：home"
            mono
            autocomplete="off"
            :error="slugError"
          />
          <RInput
            v-model="displayName"
            label="显示名称（选填）"
            placeholder="例如：首页"
            :error="displayNameError"
          />
        </div>
        <div class="grid-2">
          <div class="field">
            <label class="field-label" for="import-keywords">搜索关键词（选填，逗号分隔）</label>
            <input
              id="import-keywords"
              v-model="keywordsInput"
              class="input"
              :class="{ 'has-error': Boolean(keywordsError) }"
              placeholder="例如：主页, 房子, house"
            />
            <span v-if="keywordsError" class="field-error" role="alert">{{ keywordsError }}</span>
          </div>
          <div class="field">
            <label class="field-label" for="import-group">所属分组</label>
            <select id="import-group" v-model="groupId" class="select">
              <option value="">未分组</option>
              <option v-for="group in groups" :key="group.id" :value="group.id">
                {{ group.name }}
              </option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <div v-if="submitError" class="form-error" role="alert">{{ submitError }}</div>

    <template #footer>
      <span class="mono footer-rule">规则：^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$</span>
      <RButton :disabled="committing" @click="emit('close')">取消</RButton>
      <RButton
        variant="primary"
        :disabled="!analysis || analyzing || committing"
        @click="commit"
      >
        {{ committing ? 'IMPORTING...' : '确认导入草稿' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.import-tabs {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.file-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.file-name {
  font-size: 11.5px;
  color: var(--ink-2);
}

.paste-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.analyze-hint {
  display: block;
  margin-top: 4px;
  font-family: var(--sans);
  font-size: 11px;
  opacity: 0.85;
}

.import-preview-card {
  display: flex;
  gap: 16px;
  align-items: flex-start;
  flex-wrap: wrap;
}

.import-preview {
  width: 68px;
  height: 68px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  display: grid;
  place-items: center;
  padding: 14px;
  flex-shrink: 0;
}

.import-fields {
  flex: 1;
  min-width: 240px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.analyze-note {
  font-size: 11px;
  color: var(--klein);
}

.footer-rule {
  margin-right: auto;
  font-size: 11px;
  color: var(--ink-3);
}
</style>
