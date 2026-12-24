<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import {
  AVATAR_CROP_SIZE,
  AVATAR_PREVIEW_SIZE,
  AVATAR_ZOOM_MAX,
  AVATAR_ZOOM_MIN,
  clampCropViewport,
  encodeCompressedAvatar,
  isAcceptedAvatarMime,
  nudgeCropByKey,
} from '../../utils/avatar-crop';
import { formatErrorMessage } from '../../utils/error-messages';
import RButton from '../base/RButton.vue';
import RModal from '../base/RModal.vue';
import RSlider from '../base/RSlider.vue';

const props = defineProps<{
  open: boolean;
  file: File | null;
}>();

const emit = defineEmits<{
  close: [];
  cropped: [file: File];
  decodeFailed: [message: string];
}>();

const boardCanvas = ref<HTMLCanvasElement | null>(null);
const previewCanvas = ref<HTMLCanvasElement | null>(null);

const decoding = ref(false);
const encoding = ref(false);
const errorMsg = ref('');

const imgWidth = ref(0);
const imgHeight = ref(0);
const centerX = ref(0);
const centerY = ref(0);
const zoom = ref(1);

let bitmapSource: ImageBitmap | null = null;
let dragState: { startX: number; startY: number; originX: number; originY: number } | null = null;
let decodeToken = 0;

function releaseBitmap(): void {
  if (bitmapSource) {
    try {
      bitmapSource.close();
    } catch {
      // ignore already closed bitmap
    }
    bitmapSource = null;
  }
  dragState = null;
}

onBeforeUnmount(() => {
  decodeToken += 1;
  releaseBitmap();
});

function drawCanvases(): void {
  const board = boardCanvas.value;
  const preview = previewCanvas.value;
  const bmp = bitmapSource;
  if (!board || !bmp) {
    return;
  }
  const vp = clampCropViewport(bmp.width, bmp.height, centerX.value, centerY.value, zoom.value);
  centerX.value = vp.x;
  centerY.value = vp.y;
  zoom.value = vp.zoom;

  const ctx = board.getContext('2d');
  if (!ctx) {
    return;
  }
  ctx.clearRect(0, 0, AVATAR_CROP_SIZE, AVATAR_CROP_SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    bmp,
    vp.sx,
    vp.sy,
    vp.size,
    vp.size,
    0,
    0,
    AVATAR_CROP_SIZE,
    AVATAR_CROP_SIZE,
  );

  if (preview) {
    const pctx = preview.getContext('2d');
    if (pctx) {
      pctx.clearRect(0, 0, AVATAR_PREVIEW_SIZE, AVATAR_PREVIEW_SIZE);
      pctx.imageSmoothingEnabled = true;
      pctx.imageSmoothingQuality = 'high';
      pctx.drawImage(board, 0, 0, AVATAR_PREVIEW_SIZE, AVATAR_PREVIEW_SIZE);
    }
  }
}

async function decodeSelectedFile(file: File): Promise<void> {
  const token = ++decodeToken;
  releaseBitmap();
  errorMsg.value = '';

  if (!isAcceptedAvatarMime(file.type)) {
    emit('decodeFailed', '请选择 PNG、JPEG 或 WebP 格式的图片');
    return;
  }

  decoding.value = true;
  try {
    const bmp = await createImageBitmap(file);
    if (token !== decodeToken || !props.open) {
      bmp.close();
      return;
    }
    if (bmp.width < 1 || bmp.height < 1) {
      bmp.close();
      emit('decodeFailed', '图片尺寸异常，请更换其他图片');
      return;
    }
    bitmapSource = bmp;
    imgWidth.value = bmp.width;
    imgHeight.value = bmp.height;
    centerX.value = bmp.width / 2;
    centerY.value = bmp.height / 2;
    zoom.value = 1;
    await nextTick();
    drawCanvases();
  } catch {
    if (token === decodeToken) {
      emit('decodeFailed', '浏览器无法解码该图片，请检查文件是否损坏并更换图片重试');
    }
  } finally {
    if (token === decodeToken) {
      decoding.value = false;
    }
  }
}

watch(
  () => [props.open, props.file] as const,
  ([open, file]) => {
    if (open && file) {
      void decodeSelectedFile(file);
    } else {
      decodeToken += 1;
      decoding.value = false;
      encoding.value = false;
      errorMsg.value = '';
      releaseBitmap();
    }
  },
  { immediate: true },
);

function onZoomUpdate(nextZoom: number): void {
  zoom.value = nextZoom;
  drawCanvases();
}

function onPointerDown(event: PointerEvent): void {
  if (!event.isPrimary || encoding.value || decoding.value || !boardCanvas.value) {
    return;
  }
  boardCanvas.value.focus({ preventScroll: true });
  boardCanvas.value.setPointerCapture(event.pointerId);
  dragState = {
    startX: event.clientX,
    startY: event.clientY,
    originX: centerX.value,
    originY: centerY.value,
  };
}

function onPointerMove(event: PointerEvent): void {
  const board = boardCanvas.value;
  const bmp = bitmapSource;
  if (!dragState || !board || !bmp || !board.hasPointerCapture(event.pointerId)) {
    return;
  }
  const rect = board.getBoundingClientRect();
  if (rect.width <= 0) {
    return;
  }
  const vpSize = Math.min(bmp.width, bmp.height) / zoom.value;
  const scale = vpSize / rect.width;
  centerX.value = dragState.originX - (event.clientX - dragState.startX) * scale;
  centerY.value = dragState.originY - (event.clientY - dragState.startY) * scale;
  drawCanvases();
}

function onPointerEnd(): void {
  dragState = null;
}

function onCanvasKeydown(event: KeyboardEvent): void {
  if (encoding.value || decoding.value || !bitmapSource) {
    return;
  }
  const next = nudgeCropByKey(
    { x: centerX.value, y: centerY.value, zoom: zoom.value },
    bitmapSource.width,
    bitmapSource.height,
    event.key,
  );
  if (!next) {
    return;
  }
  event.preventDefault();
  centerX.value = next.x;
  centerY.value = next.y;
  drawCanvases();
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

async function confirmCrop(): Promise<void> {
  const board = boardCanvas.value;
  if (!board || !bitmapSource || encoding.value || decoding.value) {
    return;
  }
  encoding.value = true;
  errorMsg.value = '';
  try {
    drawCanvases();
    const { blob, mime } = await encodeCompressedAvatar((targetMime, quality) =>
      canvasToBlob(board, targetMime, quality),
    );
    const ext = mime === 'image/webp' ? 'webp' : 'jpg';
    const croppedFile = new File([blob], `avatar.${ext}`, { type: mime });
    emit('cropped', croppedFile);
  } catch (error) {
    errorMsg.value = formatErrorMessage(
      error,
      '无法压缩生成合规头像，请调整缩放范围或更换图片后重试。',
    );
  } finally {
    encoding.value = false;
  }
}

function requestClose(): void {
  if (encoding.value) {
    return;
  }
  emit('close');
}
</script>

<template>
  <RModal :open="open" title="裁剪头像" size="sm" @close="requestClose">
    <div class="crop-pane" :inert="encoding">
      <div v-if="decoding" class="crop-loading" role="status">
        正在本机解码图片…
      </div>

      <div class="crop-stage-wrap">
        <canvas
          ref="boardCanvas"
          class="crop-board"
          :width="AVATAR_CROP_SIZE"
          :height="AVATAR_CROP_SIZE"
          tabindex="0"
          aria-label="拖动画面或使用方向键移动裁剪区域"
          data-testid="avatar-crop-canvas"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerEnd"
          @pointercancel="onPointerEnd"
          @lostpointercapture="onPointerEnd"
          @keydown="onCanvasKeydown"
        />
        <div class="crop-mask-ring" aria-hidden="true" />
      </div>

      <div class="crop-preview-row">
        <canvas
          ref="previewCanvas"
          class="crop-circle-preview"
          :width="AVATAR_PREVIEW_SIZE"
          :height="AVATAR_PREVIEW_SIZE"
          aria-label="头像圆形预览"
        />
        <div class="crop-meta">
          <strong>拖动画面定位，滑块调整缩放</strong>
          <small class="mono">
            原图 {{ imgWidth }} × {{ imgHeight }} ·
            {{ file ? file.size.toLocaleString('zh-CN') : 0 }} 字节
          </small>
        </div>
      </div>

      <div class="crop-zoom-row">
        <div class="crop-zoom-head">
          <span>缩放</span>
          <output class="mono">{{ zoom.toFixed(2) }}×</output>
        </div>
        <RSlider
          :model-value="zoom"
          :min="AVATAR_ZOOM_MIN"
          :max="AVATAR_ZOOM_MAX"
          :step="0.01"
          width="100%"
          :disabled="decoding || encoding"
          aria-label="头像裁剪缩放"
          @update:model-value="onZoomUpdate"
        />
      </div>

      <p class="field-hint">
        确认裁剪后将输出 512 × 512 并自动逐级压缩至 1 MB（1,000,000 字节）以内上传；取消不会修改当前头像。
      </p>

      <div v-if="errorMsg" class="form-error" role="alert">
        {{ errorMsg }}
      </div>
    </div>

    <template #footer>
      <RButton :disabled="encoding" @click="requestClose">取消</RButton>
      <RButton
        variant="primary"
        :disabled="decoding || encoding"
        data-testid="avatar-crop-confirm"
        @click="confirmCrop"
      >
        {{ encoding ? '压缩处理中…' : '确认裁剪' }}
      </RButton>
    </template>
  </RModal>
</template>

<style scoped>
.crop-pane {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.crop-loading {
  padding: 12px;
  text-align: center;
  font-size: 12.5px;
  color: var(--ink-2);
}

.crop-stage-wrap {
  position: relative;
  width: min(320px, 100%);
  aspect-ratio: 1;
  margin: 0 auto;
  border: 1px solid var(--line-strong);
  background: var(--bg-well);
  overflow: hidden;
}

.crop-board {
  display: block;
  width: 100%;
  height: 100%;
  cursor: grab;
  touch-action: none;
}

.crop-board:active {
  cursor: grabbing;
}

.crop-board:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.crop-mask-ring {
  position: absolute;
  inset: 8%;
  border-radius: 50%;
  border: 1.5px dashed rgba(255, 255, 255, 0.86);
  box-shadow: 0 0 0 999px rgba(17, 25, 35, 0.34);
  pointer-events: none;
}

.crop-preview-row {
  display: flex;
  align-items: center;
  gap: 14px;
}

.crop-circle-preview {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  border: 1px solid var(--line-strong);
  background: var(--bg-subtle);
  flex-shrink: 0;
}

.crop-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.crop-meta strong {
  font-size: 13px;
}

.crop-meta small {
  font-size: 11.5px;
  color: var(--ink-2);
}

.crop-zoom-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.crop-zoom-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
  color: var(--ink-2);
}
</style>
