<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId } from 'vue';
import {
  MAGNETIC_BATCH_COUNT,
  MAGNETIC_FULL_STAGE_SEC,
  MAGNETIC_RAD_PER_MS,
  clamp01,
  computeDotDeflection,
  generateMagneticGlyphDots,
  quinticEase,
} from './magnetic-mark';

const uid = useId();
const etchId = `mag-etch-${uid}`;
const sheetId = `mag-sheet-${uid}`;
const ticksId = `mag-ticks-${uid}`;

const svgEl = ref<SVGSVGElement | null>(null);
const floorEl = ref<SVGGElement | null>(null);
const baseEl = ref<SVGGElement | null>(null);
const dieEl = ref<SVGGElement | null>(null);
const edgeEl = ref<SVGPathElement | null>(null);
const batchGroupEls = ref<SVGGElement[]>([]);
const reducedOutline = ref(false);

interface DotRuntime {
  node: SVGCircleElement;
  a: number;
  b: number;
}

const CORNERS: ReadonlyArray<[number, number]> = [
  [-102, -102],
  [102, -102],
  [102, 102],
  [-102, 102],
];

let dots: DotRuntime[] = [];
let rafId = 0;
let feedbackTimer: number | null = null;
let reducedMedia: MediaQueryList | null = null;

let startMs = 0;
let previousMs = 0;
let x = 0;
let y = 0;
let h = 0;
let tx = 0;
let ty = 0;
let hover = 0;

let angle = -Math.PI / 4;
let speed = 0;
let stage = 0;
let fromStage = 0;
let lastSec = 0;
let rewindSec = 0;
let fieldActive = false;

function buildDots(): void {
  const svg = svgEl.value;
  if (!svg || batchGroupEls.value.length < MAGNETIC_BATCH_COUNT) {
    return;
  }
  for (const g of batchGroupEls.value) {
    g.replaceChildren();
  }
  dots = generateMagneticGlyphDots().map((item) => {
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('r', '3.42');
    circle.setAttribute('cx', String(item.a));
    circle.setAttribute('cy', String(item.b));
    if (item.light) {
      circle.setAttribute('opacity', '.66');
    }
    batchGroupEls.value[item.batch]?.appendChild(circle);
    return { node: circle, a: item.a, b: item.b };
  });
}

function drawFrame(tSec: number, dtMs = 0): boolean {
  const floor = floorEl.value;
  const base = baseEl.value;
  const die = dieEl.value;
  const edge = edgeEl.value;
  if (!floor || !base || !die || !edge) {
    return false;
  }

  if (tSec < lastSec) {
    fromStage = stage;
    rewindSec = (0.95 * stage) / MAGNETIC_FULL_STAGE_SEC;
  }
  lastSec = tSec;
  stage =
    tSec < rewindSec && rewindSec > 0
      ? fromStage * (1 - quinticEase(tSec / rewindSec))
      : Math.min(MAGNETIC_FULL_STAGE_SEC, tSec - rewindSec);

  const targetSpeed = quinticEase((stage - 3.2) / 0.8) * (1 - hover);
  if (dtMs > 0) {
    speed += (targetSpeed - speed) * (1 - Math.exp(-dtMs / (hover ? 240 : 580)));
    angle += dtMs * speed * MAGNETIC_RAD_PER_MS;
  }

  const yaw = angle + x * 0.085;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const pitch = 0.47 + y * 0.035;

  const place = (node: SVGGElement, cx: number, cy: number, progress: number): void => {
    node.setAttribute('opacity', progress.toFixed(4));
    node.setAttribute(
      'transform',
      `matrix(${c} ${s * pitch} ${-s} ${c * pitch} ${cx - 246 * c + 85 * s} ${cy - pitch * (246 * s + 85 * c)})`,
    );
  };

  const bottom = quinticEase(stage / 1.25);
  const mid = quinticEase((stage - 0.38) / 1.35);
  const top = quinticEase((stage - 0.82) / 1.48);

  place(floor, 246 - 54 * (1 - bottom), 165 + 20 * (1 - bottom), bottom);
  place(base, 246 + 72 * (1 - mid), 125 - 15 * (1 - mid), mid);
  place(die, 246 - 35 * (1 - top) + x * 9, 85 - 24 * (1 - top) + y * 5, top);

  const dx = (9 * s) / pitch;
  const dy = (9 * c) / pitch;
  edge.setAttribute(
    'd',
    CORNERS.map(([u, v], idx) => {
      const [na, nb] = CORNERS[(idx + 1) % 4]!;
      return `M${246 + u} ${85 + v}l${na - u} ${nb - v}l${dx} ${dy}l${u - na} ${v - nb}Z`;
    }).join(''),
  );
  edge.setAttribute('fill-rule', 'nonzero');

  batchGroupEls.value.forEach((groupEl, idx) => {
    const p = quinticEase((stage - 1.4 - idx * 0.32) / 1.22);
    groupEl.setAttribute('opacity', p.toFixed(4));
    groupEl.setAttribute(
      'transform',
      `translate(${(1 - p) * ((idx % 2 ? 48 : -48) - 32 * s)} ${(p - 1) * 50 * c})`,
    );
  });

  if (h > 0.0005 || fieldActive) {
    fieldActive = h > 0.0005;
    const px = 250 * x + 4 - x * 9;
    const py = (130 * y + 45 - y * 5) / pitch;
    const u = (px * c + py * s) / 0.8;
    const v = (py * c - px * s) / 0.8;
    for (const dot of dots) {
      const du = dot.a - u;
      const dv = dot.b - v;
      const push = computeDotDeflection(du, dv, h, stage);
      if (push > 0.0001) {
        dot.node.setAttribute('transform', `translate(${(du * push).toFixed(2)} ${(dv * push).toFixed(2)})`);
      } else if (dot.node.hasAttribute('transform')) {
        dot.node.removeAttribute('transform');
      }
    }
  }

  return stage < MAGNETIC_FULL_STAGE_SEC || speed > 0.0001 || !hover;
}

function tick(now: number): void {
  const dt = Math.min(64, Math.max(0, now - previousMs));
  previousMs = now;
  const f = 1 - Math.exp(-dt / 105);
  x += (tx - x) * f;
  y += (ty - y) * f;
  h += (hover - h) * f;
  const t = (now - startMs) / 1000;
  const spinning = drawFrame(t, dt);
  if (
    !document.hidden &&
    (spinning || t < 1.7 || Math.abs(x - tx) + Math.abs(y - ty) + Math.abs(h - hover) > 0.0005)
  ) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = 0;
  }
}

function wake(): void {
  if (!rafId && !reducedMedia?.matches && !document.hidden) {
    previousMs = performance.now();
    rafId = requestAnimationFrame(tick);
  }
}

function replay(): void {
  if (reducedMedia?.matches) {
    if (feedbackTimer !== null) {
      window.clearTimeout(feedbackTimer);
    }
    reducedOutline.value = true;
    feedbackTimer = window.setTimeout(() => {
      reducedOutline.value = false;
      feedbackTimer = null;
    }, 320);
    return;
  }
  startMs = performance.now();
  wake();
}

function resetAndStart(): void {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  x = 0;
  y = 0;
  h = 0;
  tx = 0;
  ty = 0;
  hover = 0;
  angle = -Math.PI / 4;
  speed = 0;
  stage = 0;
  fromStage = 0;
  lastSec = 0;
  rewindSec = 0;
  fieldActive = false;

  if (reducedMedia?.matches) {
    drawFrame(5, 0);
  } else {
    drawFrame(0, 0);
    replay();
  }
}

function onPointerMove(event: PointerEvent): void {
  if (reducedMedia?.matches || !svgEl.value) {
    return;
  }
  const ctm = svgEl.value.getScreenCTM();
  if (!ctm) {
    return;
  }
  const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
  tx = clamp01(pt.x / 500) * 2 - 1;
  ty = clamp01(pt.y / 260) * 2 - 1;
  hover = 1;
  wake();
}

function onPointerEnter(event: PointerEvent): void {
  if (event.pointerType !== 'touch') {
    onPointerMove(event);
  }
}

function onPointerUp(event: PointerEvent): void {
  if (event.pointerType === 'touch') {
    onPointerLeave();
  }
}

function onPointerLeave(): void {
  tx = 0;
  ty = 0;
  hover = 0;
  wake();
}

function onVisibilityChange(): void {
  if (document.hidden && rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  } else if (!document.hidden && !reducedMedia?.matches) {
    wake();
  }
}

onMounted(() => {
  reducedMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  buildDots();
  resetAndStart();
  reducedMedia.addEventListener('change', resetAndStart);
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onBeforeUnmount(() => {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (feedbackTimer !== null) {
    window.clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
  reducedMedia?.removeEventListener('change', resetAndStart);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  dots = [];
});
</script>

<template>
  <button
    type="button"
    class="magnetic-art"
    :class="{ 'reduced-feedback': reducedOutline }"
    aria-label="磁印，移入减速并拨动字面，点按重新拼装"
    data-testid="home-brand-stage"
    @click="replay"
    @pointermove="onPointerMove"
    @pointerenter="onPointerEnter"
    @pointerup="onPointerUp"
    @pointerleave="onPointerLeave"
    @pointercancel="onPointerLeave"
  >
    <svg ref="svgEl" viewBox="0 0 500 260" aria-hidden="true">
      <defs>
        <pattern
          :id="etchId"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(32)"
        >
          <path stroke="currentColor" opacity=".52" d="M0 0V6" />
        </pattern>
        <path :id="sheetId" d="M144 -17H348V187H144Z" />
        <g :id="ticksId"><path d="M0-5V5M-5 0H5" /></g>
      </defs>

      <g stroke="currentColor" fill="none" opacity=".45">
        <path
          d="M12 125H487M246 2V256M65 67l360 170M65 237 425 67M65 147 425 317M65 147 425-23"
          stroke-dasharray="3 5"
        />
        <use :href="`#${ticksId}`" x="48" y="45" />
        <use :href="`#${ticksId}`" x="452" y="45" />
        <use :href="`#${ticksId}`" x="48" y="215" />
        <use :href="`#${ticksId}`" x="452" y="215" />
      </g>

      <g fill="currentColor" font-family="Menlo, monospace" font-size="10">
        <text x="40" y="109">24 × 24</text>
        <text x="410" y="76">R / 04</text>
        <text x="410" y="156">+ 1.75</text>
      </g>

      <g ref="floorEl" stroke="currentColor">
        <use :href="`#${sheetId}`" :fill="`url(#${etchId})`" />
      </g>

      <g ref="baseEl" stroke="currentColor">
        <use :href="`#${sheetId}`" fill="var(--soft)" fill-opacity=".88" />
        <path
          transform="translate(0 -40)"
          fill="none"
          stroke-dasharray="3 3"
          d="M102 125h288M174 91l144 68m-144 0 144-68"
        />
      </g>

      <g ref="dieEl">
        <path ref="edgeEl" fill="var(--deep)" />
        <use :href="`#${sheetId}`" fill="currentColor" />
        <g transform="translate(246 85) scale(.8)" fill="var(--bg)">
          <g
            v-for="batchIdx in MAGNETIC_BATCH_COUNT"
            :key="batchIdx"
            :ref="
              (el) => {
                if (el) batchGroupEls[batchIdx - 1] = el as SVGGElement;
              }
            "
          />
        </g>
      </g>
    </svg>
  </button>
</template>

<style scoped>
.magnetic-art {
  display: block;
  position: relative;
  width: 100%;
  height: 278px;
  padding: 0;
  border: 0;
  background: transparent !important;
  box-shadow: none !important;
  touch-action: pan-y;
  cursor: pointer;
}

.magnetic-art:focus-visible,
.magnetic-art.reduced-feedback {
  outline: 2px solid var(--accent);
  outline-offset: -4px;
}

.magnetic-art svg {
  display: block;
  width: 100%;
  height: 100%;
  color: var(--accent);
  pointer-events: none;
}

@media (max-width: 960px) {
  .magnetic-art {
    height: min(48vw, 225px);
  }
}
</style>
