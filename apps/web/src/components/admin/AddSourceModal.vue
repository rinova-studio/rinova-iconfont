<script setup lang="ts">
import {
  customUrlSourceRequestSchema,
  type IconSourceItem,
} from '@rinova/shared';
import { ref, watch } from 'vue';
import { ApiError } from '../../api/client';
import { sourcesApi } from '../../api/sources';
import { describeSourceErrorDetails, mapSourceError } from '../../utils/sources';
import RButton from '../base/RButton.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';

type AddTab = 'url' | 'json' | 'zip';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  close: [];
  created: [source: IconSourceItem];
}>();

const activeTab = ref<AddTab>('url');
const urlInput = ref('');
const urlFieldError = ref('');
const jsonFile = ref<File | null>(null);
const jsonFileName = ref('');
const jsonError = ref('');
const zipFile = ref<File | null>(null);
const zipFileName = ref('');
const zipError = ref('');
const busy = ref(false);
const submitError = ref('');
const submitDetails = ref<string[]>([]);
const jsonInput = ref<HTMLInputElement | null>(null);
const zipInput = ref<HTMLInputElement | null>(null);

function resetForm(): void {
  activeTab.value = 'url';
  urlInput.value = '';
  urlFieldError.value = '';
  jsonFile.value = null;
  jsonFileName.value = '';
  jsonError.value = '';
  zipFile.value = null;
  zipFileName.value = '';
  zipError.value = '';
  busy.value = false;
  submitError.value = '';
  submitDetails.value = [];
  if (jsonInput.value) {
    jsonInput.value.value = '';
  }
  if (zipInput.value) {
    zipInput.value.value = '';
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      resetForm();
    }
  },
);

function switchTab(tab: AddTab): void {
  activeTab.value = tab;
  urlFieldError.value = '';
  jsonError.value = '';
  zipError.value = '';
  submitError.value = '';
  submitDetails.value = [];
}

function onPickJson(event: Event): void {
  const file = (event.target as HTMLInputElement).files?.[0] ?? null;
  jsonFile.value = file;
  jsonFileName.value = file?.name ?? '';
  jsonError.value = '';
  submitError.value = '';
  submitDetails.value = [];
}

function onPickZip(event: Event): void {
  const file = (event.target as HTMLInputElement).files?.[0] ?? null;
  zipFile.value = file;
  zipFileName.value = file?.name ?? '';
  zipError.value = '';
  submitError.value = '';
  submitDetails.value = [];
}

function handleSubmitError(error: unknown, fallback: string): void {
  if (error instanceof ApiError) {
    if (error.code === 'SOURCE_OFFLINE_UNAVAILABLE') {
      const message = error.message || '当前处于离线模式，无法访问外部图标源';
      submitError.value = message.includes('离线模式不可外网同步')
        ? message
        : `离线模式不可外网同步：${message}`;
    } else {
      submitError.value = error.message || fallback;
    }
    submitDetails.value = describeSourceErrorDetails(error.details);
    return;
  }
  const mapped = mapSourceError(error, fallback);
  submitError.value = mapped.message;
  submitDetails.value = describeSourceErrorDetails(mapped.details);
}

async function submit(): Promise<void> {
  if (busy.value) {
    return;
  }
  submitError.value = '';
  submitDetails.value = [];
  if (activeTab.value === 'url') {
    urlFieldError.value = '';
    const parsed = customUrlSourceRequestSchema.safeParse({ baseUrl: urlInput.value });
    if (!parsed.success) {
      urlFieldError.value = parsed.error.issues[0]?.message ?? '请检查图标库地址';
      return;
    }
    busy.value = true;
    try {
      const response = await sourcesApi.adminAddCustomUrl(parsed.data);
      emit('created', response.source);
    } catch (error) {
      handleSubmitError(error, '添加在线图标源失败，请稍后重试');
    } finally {
      busy.value = false;
    }
    return;
  }
  if (activeTab.value === 'json') {
    jsonError.value = '';
    if (!jsonFile.value) {
      jsonError.value = '请选择要上传的 .json 图标库文件';
      return;
    }
    busy.value = true;
    try {
      const response = await sourcesApi.adminUploadLocalJson(jsonFile.value);
      emit('created', response.source);
    } catch (error) {
      handleSubmitError(error, '导入本地 JSON 图标库失败，请稍后重试');
    } finally {
      busy.value = false;
    }
    return;
  }
  zipError.value = '';
  if (!zipFile.value) {
    zipError.value = '请选择要上传的 .zip 图标库文件';
    return;
  }
  busy.value = true;
  try {
    const response = await sourcesApi.adminUploadLocalZip(zipFile.value);
    emit('created', response.source);
  } catch (error) {
    handleSubmitError(error, '导入本地 ZIP 图标库失败，请稍后重试');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <RModal :open="open" title="添加自定义图标源" size="lg" @close="emit('close')">
    <div class="subtabs add-tabs" role="tablist">
      <button
        class="subtab"
        :class="{ active: activeTab === 'url' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'url'"
        @click="switchTab('url')"
      >
        在线 URL
      </button>
      <button
        class="subtab"
        :class="{ active: activeTab === 'json' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'json'"
        @click="switchTab('json')"
      >
        本地 JSON
      </button>
      <button
        class="subtab"
        :class="{ active: activeTab === 'zip' }"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'zip'"
        @click="switchTab('zip')"
      >
        本地 ZIP
      </button>
    </div>

    <form class="modal-form" novalidate @submit.prevent="submit">
      <template v-if="activeTab === 'url'">
        <RInput
          v-model="urlInput"
          label="图标库地址"
          placeholder="https://icons.example.com/catalog"
          mono
          autocomplete="off"
          :disabled="busy"
          :error="urlFieldError"
          hint="仅支持 http/https 且不含账号密码；平台将读取 manifest.json，并抽检样例搜索与图标后入库。添加成功后默认启用。"
        />
      </template>

      <template v-else-if="activeTab === 'json'">
        <div class="field">
          <label class="field-label" for="local-json-file">图标库 JSON 文件</label>
          <input
            id="local-json-file"
            ref="jsonInput"
            class="file-input"
            type="file"
            accept=".json,application/json"
            :disabled="busy"
            @change="onPickJson"
          />
          <span v-if="jsonFileName" class="file-name mono">已选择：{{ jsonFileName }}</span>
          <span v-if="jsonError" class="field-error" role="alert">{{ jsonError }}</span>
          <span v-else class="field-hint">
            支持标准 Iconify JSON（prefix/icons/info）或 Rinova 扩展清单（name/author/license/icons）；图标经安全净化后整库原子入库，启用后离线可用。
          </span>
        </div>
      </template>

      <template v-else>
        <div class="field">
          <label class="field-label" for="local-zip-file">图标库 ZIP 压缩包</label>
          <input
            id="local-zip-file"
            ref="zipInput"
            class="file-input"
            type="file"
            accept=".zip,application/zip"
            :disabled="busy"
            @change="onPickZip"
          />
          <span v-if="zipFileName" class="file-name mono">已选择：{{ zipFileName }}</span>
          <span v-if="zipError" class="field-error" role="alert">{{ zipError }}</span>
          <span v-else class="field-hint">
            压缩包根目录需包含 manifest.json 及清单引用的 .svg 文件；校验清单、路径安全与 SVG 净化后整库原子入库，启用后离线可用。
          </span>
        </div>
      </template>

      <div v-if="submitError" class="form-error" role="alert">
        <div>{{ submitError }}</div>
        <ul v-if="submitDetails.length > 0" class="detail-list">
          <li v-for="(line, index) in submitDetails" :key="index">{{ line }}</li>
        </ul>
      </div>
    </form>

    <template #footer>
      <RButton :disabled="busy" @click="emit('close')">取消</RButton>
      <RButton variant="primary" :disabled="busy" @click="submit">
        {{
          busy
            ? activeTab === 'url'
              ? 'VALIDATING...'
              : 'UPLOADING...'
            : activeTab === 'url'
              ? '校验并添加'
              : '上传并导入'
        }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.add-tabs {
  margin-bottom: 4px;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.file-input {
  border: 1px dashed var(--line);
  background: var(--bg-2);
  padding: 10px;
  width: 100%;
  font-size: 12px;
}

.file-name {
  font-size: 11px;
  color: var(--ink-2);
  word-break: break-all;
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
</style>
