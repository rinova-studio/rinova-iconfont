<script setup lang="ts">
import {
  DEFAULT_TRANSFORM,
  type AiCandidate,
  type AiRegionSelection,
  type IconItem,
  type IconTransform,
} from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { projectsApi } from '../../api/projects';
import { aiApi } from '../../api/ai';
import { useAuthStore } from '../../stores/auth';
import { useToastStore } from '../../stores/toast';
import { formatErrorMessage } from '../../utils/error-messages';
import { shouldCloseOverlayOnEscape } from '../base/escape-guard';
import AppIcon from '../base/AppIcon.vue';
import RSelect from '../base/RSelect.vue';
import RSlider from '../base/RSlider.vue';
import AiModelPicker from '../AiModelPicker.vue';
import AiGlyph from './AiGlyph.vue';
import { effortOptions } from './reasoning-effort';
import {
  acceptPatch,
  commit,
  render,
  same,
  travel,
  workspace,
  type Snapshot,
  type Workspace,
} from './ai-canvas';
import { useAiRequest } from './use-ai-request';

const props = defineProps<{
  projectId: string;
  icons: IconItem[];
  icon?: IconItem | null;
  manual: boolean;
  visible: boolean;
  staged: string[];
  locked: boolean;
}>();
const emit = defineEmits<{ stage: [item: AiCandidate]; saved: []; adjust: []; close: [] }>();
const router = useRouter(),
  auth = useAuthStore(),
  toast = useToastStore();
const name = ref(props.icon?.displayName ?? '');
const description = ref(''),
  style = ref(''),
  reference = ref(''),
  instruction = ref('');
const concept = ref(''),
  proposal = ref(''),
  previous = ref(false);
const items = ref<Workspace[]>([]);
const index = ref(0);
const active = computed(() => items.value[index.value]);
const editing = computed(() => !!props.icon);
const region = ref(editing.value && !props.manual),
  selection = ref<AiRegionSelection>();
const grid = ref(true),
  dark = ref(false),
  sampleDark = ref(false),
  focus = ref(false),
  original = ref(false);
const size = ref(20),
  expanded = ref(false),
  sizes = [16, 20, 24, 32];
const saving = ref(false),
  saveError = ref('');
const pad = ref<HTMLElement>();
const {
  status,
  models,
  model,
  key,
  effort,
  running,
  message,
  error,
  elapsed,
  loading,
  load,
  choose,
  setEffort,
  submit,
  stop,
  cancel,
} = useAiRequest(
  (event) => {
    if (event.type === 'concept') concept.value = event.text;
    if (event.type !== 'candidate') return;
    if (previous.value || !items.value.length) {
      items.value = [];
      index.value = 0;
      previous.value = false;
      original.value = false;
      selection.value = undefined;
    }
    items.value.push(workspace(event.candidate));
  },
  (svg) => {
    proposal.value = svg;
    original.value = false;
  },
);
const referenceOptions = computed(() => [
  { value: '', label: '无参考' },
  ...props.icons.map((i) => ({ value: i.id, label: (i.displayName || i.slug) + ' · ' + i.slug })),
]);
function initialize() {
  const i = props.icon;
  name.value = i?.displayName ?? '';
  items.value = i
    ? [
        workspace(
          {
            id: i.id,
            svg: i.mode === 'font' && i.monochromeSvg ? i.monochromeSvg : i.originalSvg,
            name: i.displayName || i.slug,
            suggestedSlug: i.slug,
            repaired: false,
            pathLength: 0,
          },
          i.transform,
        ),
      ]
    : [];
  proposal.value = '';
  selection.value = undefined;
  index.value = 0;
}
initialize();
const dirty = computed(
  () =>
    !!proposal.value ||
    items.value.some((w) => !same(w.initial, w.current)) ||
    name.value.trim() !== (props.icon?.displayName ?? ''),
);
defineExpose({
  dirty,
  discard() {
    cancel();
    initialize();
  },
  saving,
});
const current = computed(() => active.value?.current);
const t = computed(() => current.value?.transform ?? DEFAULT_TRANSFORM);
const svg = computed(() => (current.value ? render(current.value) : ''));
const initial = computed(() => (active.value ? render(active.value.initial) : ''));
watch([svg, index, () => props.manual], () => {
  saveError.value = '';
});
const candidates = computed(() =>
  Array.from({ length: 4 }, (_, i) => (items.value[i] ? render(items.value[i]!.current) : '')),
);
const patch = computed(() => editing.value || region.value || !!proposal.value);
const comparing = computed(() => !!proposal.value);
const pair = computed(() =>
  proposal.value ? [svg.value, proposal.value] : [initial.value, svg.value],
);
const frozen = computed(
  () => props.locked || saving.value || running.value === 'patch' || comparing.value,
);
const locked = computed(
  () => frozen.value || original.value || (previous.value && !!running.value) || !active.value,
);
const canSend = computed(
  () =>
    !!model.value &&
    !loading.value &&
    !running.value &&
    !frozen.value &&
    (patch.value
      ? !!selection.value && !!svg.value && instruction.value.trim().length >= 2 && !original.value
      : description.value.trim().length >= 2),
);
const readout = computed(() =>
  selection.value
    ? selection.value.width + ' × ' + selection.value.height + ' / 24 × 24'
    : '请在画布上拖动框选',
);
const stopLabel = computed(() => (running.value === 'patch' ? '停止重绘' : '停止生成'));
function configure() {
  const returnTo =
    '/workbench/' +
    props.projectId +
    '/draft?openCreator=' +
    (props.icon ? 'ai-adjust&icon=' + encodeURIComponent(props.icon.slug) : 'ai');
  void router.push({ path: '/admin', query: { tab: 'ai', returnTo } });
}
watch(
  [() => props.visible, () => props.manual],
  () => {
    end();
    cancel();
    focus.value = false;
    original.value = false;
    selection.value = undefined;
    region.value = !!proposal.value || (editing.value && !props.manual);
    if (props.visible && !props.manual) void load();
  },
  { flush: 'sync' },
);
function send() {
  if (!canSend.value || drag.value) return;
  saveError.value = '';
  if (patch.value && selection.value) {
    void submit({
      kind: 'patch',
      svg: svg.value,
      selection: { ...selection.value },
      prompt: instruction.value.trim(),
    });
  } else {
    previous.value = !!items.value.length;
    concept.value = '';
    void submit({
      kind: 'create',
      projectId: props.projectId,
      prompt: description.value.trim(),
      style: style.value.trim() || undefined,
      referenceIconId: reference.value || undefined,
    });
  }
}
function decide(accept: boolean) {
  const w = active.value;
  if (!proposal.value || !w) return;
  if (accept) {
    commit(w, acceptPatch(proposal.value, w.current.transform));
    selection.value = undefined;
    region.value = editing.value;
  }
  proposal.value = '';
  message.value = accept ? '已接受修改，可撤销或继续编辑。' : '已放弃本次修改。';
}
function select(i: number) {
  if (!items.value[i] || frozen.value || drag.value) return;
  index.value = i;
  selection.value = undefined;
  original.value = false;
  region.value = false;
}
function mode(local: boolean) {
  if (locked.value || (running.value && local)) return;
  if (local && props.manual) emit('adjust');
  region.value = local;
  selection.value = undefined;
}
function transform(change: Partial<IconTransform>) {
  const w = active.value;
  if (!w || locked.value || drag.value) return;
  selection.value = undefined;
  commit(w, { ...w.current, transform: { ...w.current.transform, ...change } });
}
function history(action: 'reset' | 'undo' | 'redo') {
  const w = active.value;
  if (!w || locked.value || drag.value) return;
  selection.value = undefined;
  if (action === 'reset')
    commit(w, editing.value ? { ...w.current, transform: { ...DEFAULT_TRANSFORM } } : w.initial);
  else travel(w, action === 'undo');
}
function rotate() {
  transform({ rotate: ((t.value.rotate + 90) % 360) as IconTransform['rotate'] });
}
function flip() {
  transform(t.value.rotate % 180 ? { flipV: !t.value.flipV } : { flipH: !t.value.flipH });
}
function switchItem(e: KeyboardEvent, i: number) {
  const count = items.value.length;
  if (!count || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const next = (i + (e.key === 'ArrowLeft' ? -1 : 1) + count) % count;
  select(next);
  ((e.currentTarget as HTMLElement).parentElement?.children[next] as HTMLElement)?.focus();
}
const minimum = computed(() => (editing.value ? 60 : 50));
function zoom(delta: number) {
  transform({ scale: Math.min(140, Math.max(minimum.value, t.value.scale + delta)) });
}
function move(x: number, y: number) {
  transform({
    offsetX: t.value.offsetX + (x * 100) / 24,
    offsetY: t.value.offsetY + (y * 100) / 24,
  });
}
function nudge(e: KeyboardEvent) {
  if (locked.value || !e.key.startsWith('Arrow')) return;
  e.preventDefault();
  const step = e.shiftKey ? 1 : 0.25;
  move(
    e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
    e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
  );
}
function point(e: PointerEvent) {
  const r = pad.value!.getBoundingClientRect();
  const grid = (v: number) => Math.max(0, Math.min(24, Math.round(v * 4) / 4));
  return {
    x: grid(((e.clientX - r.left) * 24) / r.width),
    y: grid(((e.clientY - r.top) * 24) / r.height),
  };
}
const drag = ref<{ x: number; y: number; id: number; start: Snapshot }>();
function down(e: PointerEvent) {
  if (locked.value || !active.value || drag.value || e.button !== 0) return;
  pad.value!.focus({ preventScroll: true });
  pad.value!.setPointerCapture(e.pointerId);
  drag.value = { ...point(e), id: e.pointerId, start: active.value.current };
  selection.value = undefined;
}
function motion(e: PointerEvent) {
  const d = drag.value,
    w = active.value;
  if (!d || !w || e.pointerId !== d.id) return;
  const { x, y } = point(e),
    dx = x - d.x,
    dy = y - d.y;
  if (region.value) {
    selection.value =
      Math.abs(dx) >= 1 && Math.abs(dy) >= 1
        ? { x: Math.min(x, d.x), y: Math.min(y, d.y), width: Math.abs(dx), height: Math.abs(dy) }
        : undefined;
  } else {
    const a = d.start.transform;
    w.current = {
      ...d.start,
      transform: {
        ...a,
        offsetX: a.offsetX + (dx * 100) / 24,
        offsetY: a.offsetY + (dy * 100) / 24,
      },
    };
  }
}
function end(e?: PointerEvent) {
  const d = drag.value,
    w = active.value;
  if (!d || !w || (e && e.pointerId !== d.id)) return;
  if (e?.type === 'pointerup') motion(e);
  const final = w.current;
  w.current = d.start;
  if (e?.type === 'pointerup') commit(w, final);
  else selection.value = undefined;
  drag.value = undefined;
}
function escape(e: KeyboardEvent) {
  if (!props.visible || !shouldCloseOverlayOnEscape(e, 'drawer')) return;
  if (drag.value) end();
  else if (focus.value) focus.value = false;
  else if (original.value) original.value = false;
  else if (comparing.value) decide(false);
  else if (region.value && !running.value) {
    selection.value = undefined;
    region.value = false;
  } else if (!saving.value) emit('close');
  e.preventDefault();
}
onMounted(() => window.addEventListener('keydown', escape));
onBeforeUnmount(() => window.removeEventListener('keydown', escape));
function download() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([svg.value], { type: 'image/svg+xml' }));
  a.download = active.value!.candidate.suggestedSlug + '.svg';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function save(action: 'stage' | 'save' | 'copy') {
  const w = active.value,
    i = props.icon;
  if (!w || locked.value || drag.value) return;
  saving.value = true;
  saveError.value = '';
  const final = svg.value;
  try {
    if (action === 'stage' && props.staged.includes(final)) {
      toast.show('此版本已在核对清单中。');
      return;
    }
    if (
      !i ||
      w.current.svg !== w.initial.svg ||
      (i.sourceMeta?.kind === 'ai' && !same(w.current, w.initial))
    )
      await aiApi.checkCanvas(final);
    else if (!same(w.current, w.initial)) {
      const canvas = pad.value?.querySelector('svg');
      const box = canvas?.getBBox();
      if (
        !box ||
        box.x < -0.001 ||
        box.y < -0.001 ||
        box.x + box.width > 24.001 ||
        box.y + box.height > 24.001
      )
        throw new Error('图形超出画板，请调整位置或缩放。');
    }
    if (action === 'stage') {
      emit('stage', { ...w.candidate, svg: final });
      return;
    }
    if (!i) return;
    const displayName = name.value.trim();
    if (action === 'save') {
      await projectsApi.updateIcon(props.projectId, i.id, {
        displayName,
        expectedVersion: i.version,
        adjustment: {
          transform: w.current.transform,
          svg: w.current.svg === w.initial.svg ? undefined : w.current.svg,
        },
      });
    } else {
      let n = 2;
      const used = new Set(props.icons.map((x) => x.slug));
      const base = i.slug.slice(0, 54).replace(/-+$/, '');
      while (used.has(base + '-v' + n)) n++;
      const result = await projectsApi.commitImportBatch(props.projectId, [
        {
          svg: final,
          displayName: (displayName || i.slug).slice(0, 37) + ' 副本',
          slug: base + '-v' + n,
          groupId: i.groupId ?? undefined,
          allowDuplicateGraphic: true,
          sourceMeta: {
            kind: 'ai',
            sourceName: '基于草稿另存',
            license: i.sourceMeta?.license ?? 'Team-Owned',
          },
        },
      ]);
      if (result.results[0]?.status !== 'created')
        throw new Error(result.results[0]?.message || '另存失败');
    }
    toast.show(action === 'save' ? '已保存到草稿' : '已另存为新图标');
    emit('saved');
  } catch (e) {
    saveError.value = formatErrorMessage(e, '草稿未保存，请核对项目状态后重试。');
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <div class="studio" :class="{ focus }">
    <aside>
      <header>
        <h2>
          <AppIcon name="sparkle" :size="20" />
          {{ manual ? '手动微调' : editing ? 'AI 局部调整' : '图标创作' }}
        </h2>
        <div v-if="!manual" class="picker">
          <AiModelPicker
            :model-value="key"
            :models="models"
            :default-key="status?.defaultKey"
            :disabled="!!running || frozen"
            @update:model-value="choose"
          />
        </div>
      </header>
      <div class="form">
        <label v-if="editing"
          >显示名称<input
            v-model="name"
            class="input"
            maxlength="40"
            :disabled="frozen"
            :placeholder="icon?.slug"
        /></label>
        <template v-if="manual && !proposal">
          <label
            >缩放 · {{ t.scale }}%<RSlider
              :model-value="t.scale"
              :min="minimum"
              :max="140"
              :step="5"
              :disabled="locked"
              aria-label="缩放"
              @update:model-value="transform({ scale: $event })"
          /></label>
          <label v-for="axis in ['offsetX', 'offsetY'] as const" :key="axis"
            >{{ axis === 'offsetX' ? '水平' : '垂直' }} · {{ (t[axis] * 0.24).toFixed(2) }}
            <RSlider
              :model-value="t[axis] * 0.24"
              :min="-12"
              :max="12"
              :step="0.25"
              :disabled="locked"
              :aria-label="axis === 'offsetX' ? '水平' : '垂直'"
              @update:model-value="transform({ [axis]: ($event * 100) / 24 })"
            />
          </label>
          <label
            >旋转 · {{ t.rotate }}°<RSlider
              :model-value="t.rotate"
              :min="0"
              :max="270"
              :step="90"
              :disabled="locked"
              aria-label="旋转"
              @update:model-value="transform({ rotate: $event as IconTransform['rotate'] })"
          /></label>
          <p>拖动画布或用方向键微调。按住 Shift 可每次移动 1 格。</p>
        </template>
        <template v-else>
          <div v-if="!model && !loading" class="notice" data-testid="ai-disabled-notice">
            AI 服务暂不可用，请联系管理员启用模型。
            <button @click="load">刷新</button>
            <button v-if="auth.isAdmin" @click="configure">前往 AI 配置</button>
          </div>
          <template v-if="!patch">
            <label
              >图标描述<textarea
                v-model="description"
                class="textarea"
                maxlength="400"
                placeholder="描述用途、轮廓和希望保留的细节"
                :disabled="!!running || frozen"
                @keydown.meta.enter.prevent="send"
                @keydown.ctrl.enter.prevent="send"
              />
            </label>
            <div class="two">
              <label
                >风格偏好<input
                  v-model="style"
                  class="input"
                  placeholder="自由探索"
                  maxlength="120"
                  :disabled="!!running || frozen"
              /></label>
              <label
                >参考图标<RSelect
                  v-model="reference"
                  :options="referenceOptions"
                  aria-label="参考图标"
                  :disabled="!!running || frozen"
              /></label>
            </div>
            <p>仅发送描述、风格和所选的单枚参考图标。</p>
          </template>
          <template v-else>
            <div>
              <div class="between">
                <b>重绘区域</b><button :disabled="frozen" @click="mode(true)">重新框选</button
                ><button :disabled="frozen" @click="selection = undefined">清除</button>
              </div>
              <div class="notice mono"><AppIcon name="crop" /> {{ readout }}</div>
            </div>
            <label
              >修改说明<textarea
                v-model="instruction"
                class="textarea"
                maxlength="400"
                :disabled="frozen"
                placeholder="描述选区内要修改的内容"
                @keydown.meta.enter.prevent="send"
                @keydown.ctrl.enter.prevent="send"
              />
            </label>
            <p>将发送当前图形、选区和说明。请框住完整的局部图形，框外部分会保持不变。</p>
          </template>
          <div v-if="proposal" class="two">
            <button class="btn" @click="decide(false)">放弃修改</button
            ><button class="btn btn-blue" @click="decide(true)">接受修改</button>
          </div>
          <div v-else class="two action">
            <label
              >推理强度<RSelect
                :model-value="effort"
                :options="effortOptions()"
                aria-label="推理强度"
                :disabled="!!running || frozen || !model"
                @change="setEffort"
            /></label>
            <button v-if="running" class="btn" @click="stop">
              {{ stopLabel }} · {{ elapsed }}s
            </button>
            <button v-else class="btn btn-blue" :disabled="!canSend" @click="send">
              <AppIcon name="sparkle" />{{ patch ? '重绘选区' : active ? '再次生成' : '生成图标' }}
            </button>
          </div>
          <p v-if="!proposal">请按模型文档选择强度。服务商可能忽略设置，平台无法确认是否生效。</p>
          <button v-if="patch && !editing && !proposal" :disabled="!!running" @click="mode(false)">
            返回图标描述
          </button>
        </template>
      </div>
      <section class="feedback">
        <strong v-if="!manual"
          ><AppIcon name="sparkle" /> {{ patch ? '调整说明' : '设计构思' }}</strong
        >
        <p role="status">{{ loading ? '正在读取模型' : message }}</p>
        <p v-if="!patch && concept" class="concept">{{ concept }}</p>
        <p v-if="error && !saving" role="alert">{{ error }}</p>
      </section>
    </aside>
    <footer>
      <p v-if="saveError" role="alert">{{ saveError }}</p>
      <div v-if="active" class="result">
        <AiGlyph :svg="editing ? initial : svg" :size="42" />
        <div>
          <b>{{ active.candidate.name }}</b
          ><small>{{ editing ? '上次保存 · ' : '' }}{{ active.candidate.suggestedSlug }}</small>
        </div>
        <button v-if="!editing" aria-label="下载 SVG" :disabled="locked" @click="download">
          <AppIcon name="download" />
        </button>
      </div>
      <button
        v-if="editing"
        class="btn btn-blue"
        :disabled="!dirty || locked"
        @click="save('save')"
      >
        {{ saving ? '正在保存' : '保存到草稿' }}
      </button>
      <button v-if="editing" :disabled="locked" @click="save('copy')">另存为新图标</button>
      <button v-else class="btn btn-blue" :disabled="locked" @click="save('stage')">
        <AppIcon name="plus" />加入核对清单
      </button>
    </footer>
    <main :class="{ dark }">
      <div class="stage">
        <div class="bar">
          <div class="heading">
            <small v-if="!editing" :class="{ previous }"
              >{{ previous ? '上次候选' : '方案' }} 0{{ index + 1 }}</small
            >
            <b>{{
              original
                ? '原图'
                : proposal
                  ? '前后对比'
                  : editing
                    ? region
                      ? '局部重绘'
                      : '整体微调'
                    : active?.candidate.name || '图标画布'
            }}</b>
            <span>{{
              region ? '拖动重选区域' : editing ? '拖动调整位置' : active?.candidate.feature
            }}</span>
          </div>
          <div class="tools">
            <button v-if="running" class="canvas-stop" @click="stop">
              {{ stopLabel }} {{ elapsed }}s
            </button>
            <button
              :disabled="!active || comparing || running === 'patch'"
              :aria-pressed="original"
              @click="original = !original"
            >
              <AppIcon name="eye" />原图
            </button>
            <button aria-label="网格" :aria-pressed="grid" @click="grid = !grid">
              <AppIcon name="grid" />
            </button>
            <button aria-label="画布明暗反色" :aria-pressed="dark" @click="dark = !dark">
              <AppIcon name="theme" />
            </button>
            <button
              :aria-label="focus ? '退出专注' : '专注视图'"
              :aria-pressed="focus"
              @click="focus = !focus"
            >
              <AppIcon name="focus" />
            </button>
          </div>
        </div>
        <div
          class="space"
          :class="{ compare: proposal }"
          :data-testid="proposal ? 'ai-region-compare' : 'ai-canvas'"
        >
          <div
            v-if="!proposal"
            ref="pad"
            class="board"
            :class="{ grid, region, locked }"
            tabindex="0"
            aria-label="图标画布，方向键微调"
            @keydown="nudge"
            @pointerdown="down"
            @pointermove="motion"
            @pointerup="end"
            @pointercancel="end"
            @lostpointercapture="end"
          >
            <AiGlyph v-if="svg" :svg="original ? initial : svg" />
            <span v-else>{{ running ? '等待可用方案' : '图标预览' }}</span>
            <div
              v-if="selection && !original"
              class="selection"
              :style="{
                left: (selection.x / 24) * 100 + '%',
                top: (selection.y / 24) * 100 + '%',
                width: (selection.width / 24) * 100 + '%',
                height: (selection.height / 24) * 100 + '%',
              }"
            />
          </div>
          <div v-for="(image, n) in proposal ? pair : []" :key="n" class="board" :class="{ grid }">
            <AiGlyph :svg="image" /><b>{{ n ? '修改后' : '修改前' }}</b>
          </div>
        </div>
        <div class="bottom">
          <small>24 × 24　SVG</small>
          <div v-if="proposal" class="toolbar">
            <button @click="decide(false)">放弃修改</button
            ><button class="btn btn-blue" @click="decide(true)">接受修改</button>
          </div>
          <div v-else class="toolbar">
            <button
              aria-label="移动"
              :aria-pressed="!region"
              :disabled="locked"
              @click="mode(false)"
            >
              <AppIcon name="move" />
            </button>
            <button
              :aria-pressed="region"
              aria-label="框选局部精修"
              :disabled="locked || !!running"
              @click="mode(true)"
            >
              <AppIcon name="crop" /><span>{{ editing ? '框选' : '局部精修' }}</span>
            </button>
            <button aria-label="顺时针旋转 90°" :disabled="locked" @click="rotate">
              <AppIcon name="refresh" />90°
            </button>
            <button aria-label="水平翻转" :disabled="locked" @click="flip">
              <AppIcon name="flip" />
            </button>
            <button aria-label="缩小" :disabled="locked || t.scale <= minimum" @click="zoom(-5)">
              −
            </button>
            <b class="mono">{{ Math.round(t.scale) }}%</b>
            <button aria-label="放大" :disabled="locked || t.scale >= 140" @click="zoom(5)">
              ＋
            </button>
            <button
              aria-label="撤销"
              :disabled="locked || !active?.undo.length"
              @click="history('undo')"
            >
              <AppIcon name="undo" />
            </button>
            <button
              aria-label="重做"
              :disabled="locked || !active?.redo.length"
              @click="history('redo')"
            >
              <AppIcon name="redo" />
            </button>
            <button :disabled="locked" @click="history('reset')">
              <AppIcon name="undo" />复位
            </button>
          </div>
          <small
            >X {{ (t.offsetX * 0.24).toFixed(2) }}　Y {{ (t.offsetY * 0.24).toFixed(2) }}</small
          >
        </div>
      </div>
      <div v-if="!editing && !proposal" class="choices" role="group" aria-label="选择图标方案">
        <button
          v-for="(image, i) in candidates"
          :key="i"
          :aria-pressed="!!image && index === i"
          :disabled="!image || frozen"
          @click="select(i)"
          @keydown="switchItem($event, i)"
        >
          <small>0{{ i + 1 }}</small
          ><AiGlyph v-if="image" :svg="image" :size="58" />
          <span
            ><b>{{ items[i]?.candidate.name || '方案 0' + (i + 1) }}</b>
            <span>{{
              items[i]?.candidate.feature ||
              (image ? '单色图标' : running ? '等待生成' : '暂无方案')
            }}</span></span
          >
          <i v-if="image && index === i" aria-label="已选中">✓</i>
        </button>
      </div>
      <section class="samples" :class="{ 'sample-dark': sampleDark }">
        <strong
          >{{ editing || proposal ? '实际尺寸预览' : '工具栏预览' }}
          <small v-if="!editing && !proposal">实际尺寸</small></strong
        >
        <div v-if="editing || proposal" class="pairs">
          <div v-for="n in sizes" :key="n">
            <small>{{ n }}px</small>
            <div><AiGlyph :svg="pair[0]!" :size="n" />→<AiGlyph :svg="pair[1]!" :size="n" /></div>
          </div>
        </div>
        <div v-else class="strips">
          <div v-for="n in expanded ? sizes : [size]" :key="n" class="strip">
            <small v-if="expanded">{{ n }}px</small><AppIcon name="search" :size="n" /><AppIcon
              name="folder"
              :size="n"
            />
            <button
              v-for="(image, i) in candidates"
              :key="i"
              :aria-label="n + 'px 方案 ' + (i + 1)"
              :aria-pressed="!!image && i === index"
              :disabled="!image || frozen"
              @click="select(i)"
            >
              <AiGlyph v-if="image" :svg="image" :size="n" /><span v-else>·</span>
            </button>
            <AppIcon name="sliders" :size="n" />
          </div>
        </div>
        <div class="tools">
          <template v-if="!editing && !proposal">
            <button
              v-for="n in sizes"
              :key="n"
              :aria-pressed="size === n && !expanded"
              @click="
                size = n;
                expanded = false;
              "
            >
              {{ n }}</button>px
            <button :aria-pressed="expanded" @click="expanded = !expanded">
              {{ expanded ? '收起' : '全部' }}
            </button> </template
          ><small v-else>{{ proposal ? '修改前 → 修改后' : '已保存 → 当前' }}</small>
          <button
            aria-label="切换实际尺寸背景"
            :aria-pressed="sampleDark"
            @click="sampleDark = !sampleDark"
          >
            <AppIcon name="moon" />
          </button>
        </div>
      </section>
    </main>
  </div>
</template>
<style scoped src="./ai-workspace.css"></style>
