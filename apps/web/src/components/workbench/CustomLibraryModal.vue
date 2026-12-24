<script setup lang="ts">
import type { IconSourceItem } from '@rinova/shared';
import { ref, watch } from 'vue';
import { sourcesApi } from '../../api/sources';
import { formatErrorMessage } from '../../utils/error-messages';
import AppIcon from '../base/AppIcon.vue';
import RButton from '../base/RButton.vue';
import RInput from '../base/RInput.vue';
import RModal from '../base/RModal.vue';

type CustomSourceMode = 'url' | 'json' | 'zip';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  close: [];
  created: [source: IconSourceItem];
}>();

const mode = ref<CustomSourceMode>('url');
const baseUrl = ref('');
const selectedFile = ref<File | null>(null);
const dragging = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);
const busy = ref(false);
const errorMsg = ref('');

function resetState(): void {
  mode.value = 'url';
  baseUrl.value = '';
  selectedFile.value = null;
  busy.value = false;
  errorMsg.value = '';
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      resetState();
    }
  },
);

function switchMode(next: CustomSourceMode): void {
  if (busy.value || mode.value === next) {
    return;
  }
  mode.value = next;
  selectedFile.value = null;
  errorMsg.value = '';
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

function handleFileChange(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  selectedFile.value = file;
  errorMsg.value = '';
}

function handleFileDrop(event: DragEvent): void {
  dragging.value = false;
  if (busy.value) {
    return;
  }
  const file = event.dataTransfer?.files?.[0] ?? null;
  if (file) {
    selectedFile.value = file;
    errorMsg.value = '';
  }
}

async function submitCustomSource(): Promise<void> {
  if (busy.value) {
    return;
  }
  errorMsg.value = '';

  if (mode.value === 'url') {
    const trimmed = baseUrl.value.trim();
    if (!trimmed) {
      errorMsg.value = '请填写在线图标源服务根地址';
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errorMsg.value = '请输入以 http:// 或 https:// 开头的服务根地址';
        return;
      }
      if (/\.json$/i.test(parsed.pathname)) {
        errorMsg.value = '请填写提供 manifest.json 与搜索接口的服务根地址，而非单个 .json 文件直链';
        return;
      }
    } catch {
      errorMsg.value = '请输入合法的 HTTP 或 HTTPS 服务根地址';
      return;
    }

    busy.value = true;
    try {
      const res = await sourcesApi.addCustomUrl({ baseUrl: trimmed });
      emit('created', res.source);
      emit('close');
    } catch (error) {
      // 保留已输入的地址供用户修正重试
      errorMsg.value = formatErrorMessage(error, '添加在线图标库失败，请检查地址与服务清单');
    } finally {
      busy.value = false;
    }
    return;
  }

  const ext = mode.value === 'json' ? '.json' : '.zip';
  const file = selectedFile.value;
  if (!file) {
    errorMsg.value = `请先选择要上传的 ${ext} 文件`;
    return;
  }
  if (!file.name.toLowerCase().endsWith(ext) || file.size === 0) {
    errorMsg.value = `请选择非空的 ${ext} 文件`;
    return;
  }

  busy.value = true;
  try {
    const res =
      mode.value === 'json'
        ? await sourcesApi.uploadLocalJson(file)
        : await sourcesApi.uploadLocalZip(file);
    emit('created', res.source);
    emit('close');
  } catch (error) {
    errorMsg.value = formatErrorMessage(error, '解析并导入本地图库失败，请核对文件结构后重试');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <RModal :open="open" title="自定义图库" size="sm" @close="!busy && emit('close')">
    <div class="custom-lib-shell">
      <div class="source-tabs" role="tablist" aria-label="自定义图库来源类型">
        <button
          type="button"
          role="tab"
          class="source-tab"
          :class="{ on: mode === 'url' }"
          :aria-selected="mode === 'url'"
          data-testid="custom-tab-url"
          @click="switchMode('url')"
        >
          在线 JSON 地址
        </button>
        <button
          type="button"
          role="tab"
          class="source-tab"
          :class="{ on: mode === 'json' }"
          :aria-selected="mode === 'json'"
          data-testid="custom-tab-json"
          @click="switchMode('json')"
        >
          本地 JSON
        </button>
        <button
          type="button"
          role="tab"
          class="source-tab"
          :class="{ on: mode === 'zip' }"
          :aria-selected="mode === 'zip'"
          data-testid="custom-tab-zip"
          @click="switchMode('zip')"
        >
          本地 SVG ZIP
        </button>
      </div>

      <div v-if="mode === 'url'" class="source-panel">
        <RInput
          v-model="baseUrl"
          label="在线图标源服务根地址"
          type="url"
          placeholder="https://icons.example.com/team-icons"
          mono
          required
          @update:model-value="errorMsg = ''"
        />
        <p class="field-hint">
          服务根地址须提供 <code class="mono">manifest.json</code> 与搜索接口；不支持单个
          Iconfont JSON 直链。添加后仅注册为图库来源，不会直接写入当前项目。
        </p>
      </div>

      <div v-else class="source-panel">
        <input
          ref="fileInputRef"
          type="file"
          :accept="mode === 'json' ? '.json,application/json' : '.zip,application/zip'"
          class="visually-hidden"
          @change="handleFileChange"
        />

        <div
          class="file-picker-box"
          :class="{ dragging }"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="handleFileDrop"
        >
          <button
            type="button"
            class="btn"
            :disabled="busy"
            @click="fileInputRef?.click()"
          >
            <AppIcon name="upload" :size="14" />
            <span>{{ mode === 'json' ? '选择 JSON 图库文件' : '选择 SVG ZIP 压缩包' }}</span>
          </button>

          <span class="file-name mono">
            {{
              selectedFile
                ? `${selectedFile.name} (${Math.ceil(selectedFile.size / 1024)} KB)`
                : mode === 'json'
                  ? '拖拽 .json 文件到此或点击左侧按钮选择'
                  : '拖拽 .zip 压缩包到此或点击左侧按钮选择'
            }}
          </span>
        </div>

        <p v-if="mode === 'json'" class="field-hint">
          支持 Rinova 图标数组或具备作者、许可等完整元数据的 Iconify JSON 图标集。添加成功后可在「外部图库」中检索选用，并在平台「离线同步」中查看。
        </p>
        <p v-else class="field-hint">
          ZIP 压缩包根目录须包含 <code class="mono">manifest.json</code> 及清单声明的
          <code class="mono">.svg</code> 文件，平台将自动执行解压限制与 SVG 安全净化校验。
        </p>
      </div>

      <div v-if="errorMsg" class="form-error" role="alert">
        {{ errorMsg }}
      </div>
    </div>

    <template #footer>
      <RButton :disabled="busy" @click="emit('close')">取消</RButton>
      <RButton
        variant="primary"
        :disabled="busy"
        data-testid="custom-lib-submit"
        @click="submitCustomSource"
      >
        {{ busy ? '校验导入中…' : '导入图库' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.custom-lib-shell {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.source-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

.source-tab {
  min-height: var(--ctrl-h);
  padding: 0 8px;
  font-size: 12.5px;
  color: var(--ink-2);
  border-right: 1px solid var(--line);
}

.source-tab:last-child {
  border-right: 0;
}

.source-tab:hover {
  color: var(--ink);
}

.source-tab.on {
  background: var(--soft);
  color: var(--accent);
  font-weight: 600;
  box-shadow: inset 0 -2px 0 var(--accent);
}

.source-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.file-picker-box {
  padding: 14px;
  border: 1px dashed var(--line-strong);
  background: var(--bg-subtle);
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  transition: border-color 0.14s var(--ease), background 0.14s var(--ease);
}

.file-picker-box.dragging,
.file-picker-box:hover {
  border-color: var(--accent);
}

.file-picker-box.dragging {
  background: var(--soft);
}

.file-name {
  font-size: 12px;
  color: var(--ink-2);
  overflow-wrap: anywhere;
}
</style>
