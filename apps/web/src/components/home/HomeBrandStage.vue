<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

interface Pt {
  x: number;
  y: number;
}

interface NibPoly {
  id: string;
  pts: Pt[];
  accent?: boolean;
  stroke: string;
}

const FILM_DURATION = 12400;
const STILL_SEC = 7.35;
const SVG_NS = 'http://www.w3.org/2000/svg';

const NIB_POLYS: NibPoly[] = [
  {
    id: 'stem',
    pts: [
      { x: 42, y: 34 },
      { x: 64, y: 34 },
      { x: 64, y: 122 },
      { x: 42, y: 122 },
    ],
    stroke: 'var(--ink)',
  },
  {
    id: 'top',
    pts: [
      { x: 72, y: 34 },
      { x: 102, y: 34 },
      { x: 102, y: 56 },
      { x: 72, y: 56 },
    ],
    stroke: 'var(--ink)',
  },
  {
    id: 'accent',
    accent: true,
    pts: [
      { x: 109.2, y: 34 },
      { x: 130, y: 34 },
      { x: 130, y: 80 },
      { x: 109.2, y: 80 },
    ],
    stroke: 'var(--accent)',
  },
  {
    id: 'mid',
    pts: [
      { x: 72, y: 64 },
      { x: 102, y: 64 },
      { x: 102, y: 82 },
      { x: 72, y: 82 },
    ],
    stroke: 'var(--ink)',
  },
  {
    id: 'leg',
    pts: [
      { x: 72, y: 90 },
      { x: 95.6, y: 90 },
      { x: 130, y: 122 },
      { x: 102.8, y: 122 },
    ],
    stroke: 'var(--ink)',
  },
];

const MARK_POLYS: NibPoly[] = [
  {
    id: 'stem',
    pts: [
      { x: 5, y: 5 },
      { x: 10.5, y: 5 },
      { x: 10.5, y: 27 },
      { x: 5, y: 27 },
    ],
    stroke: 'var(--ink)',
  },
  {
    id: 'top',
    pts: [
      { x: 12.5, y: 5 },
      { x: 20, y: 5 },
      { x: 20, y: 10.5 },
      { x: 12.5, y: 10.5 },
    ],
    stroke: 'var(--ink)',
  },
  {
    id: 'accent',
    accent: true,
    pts: [
      { x: 21.8, y: 5 },
      { x: 27, y: 5 },
      { x: 27, y: 16.5 },
      { x: 21.8, y: 16.5 },
    ],
    stroke: 'var(--accent)',
  },
  {
    id: 'mid',
    pts: [
      { x: 12.5, y: 12.5 },
      { x: 20, y: 12.5 },
      { x: 20, y: 17 },
      { x: 12.5, y: 17 },
    ],
    stroke: 'var(--ink)',
  },
  {
    id: 'leg',
    pts: [
      { x: 12.5, y: 19 },
      { x: 18.4, y: 19 },
      { x: 27, y: 27 },
      { x: 20.2, y: 27 },
    ],
    stroke: 'var(--ink)',
  },
];

const ANCHOR_BINDINGS = [
  { polyIdx: 0, vertIdx: 0, dx: -14, dy: -11 },
  { polyIdx: 0, vertIdx: 3, dx: -13, dy: 9 },
  { polyIdx: 2, vertIdx: 1, dx: 15, dy: -12 },
  { polyIdx: 2, vertIdx: 2, dx: 12, dy: 8 },
  { polyIdx: 4, vertIdx: 2, dx: 14, dy: 11 },
  { polyIdx: 4, vertIdx: 3, dx: -9, dy: 12 },
];

const SPECIMEN_CELLS = [
  {
    name: 'home',
    code: 'E001',
    d: 'M4 10.5L12 4l8 6.5V20h-5v-5.5H9V20H4z',
    accentDot: [12, 10.5] as [number, number],
  },
  {
    name: 'grid',
    code: 'E002',
    d: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
    accentDot: [16.75, 7.25] as [number, number],
  },
  {
    name: 'spark',
    code: 'E003',
    d: 'M12 3l2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3z',
    accentDot: [12, 12] as [number, number],
  },
  {
    name: 'layers',
    code: 'E004',
    d: 'M12 4l8 4-8 4-8-4zM4 12.5l8 4 8-4M4 16.5l8 4 8-4',
    accentDot: [12, 8] as [number, number],
  },
  {
    name: 'copy',
    code: 'E005',
    d: 'M9 9h11v11H9zM5 15H4V4h11v1',
    accentDot: [14.5, 14.5] as [number, number],
  },
  {
    name: 'archive',
    code: 'E006',
    d: 'M4 5h16v4H4zM5.5 9v10.5h13V9M9.5 13.5h5',
    accentDot: [12, 13.5] as [number, number],
  },
];

const WORDMARK_LETTERS = [
  { ch: 'R', x: 162, accent: true },
  { ch: 'I', x: 179 },
  { ch: 'N', x: 190 },
  { ch: 'O', x: 208 },
  { ch: 'V', x: 226 },
  { ch: 'A', x: 243 },
];

const svgRef = ref<SVGSVGElement | null>(null);
let rafId: number | null = null;
let startTs: number | null = null;
let reducedMotion = false;
let mediaQuery: MediaQueryList | null = null;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutExpo(t: number): number {
  const c = clamp(t, 0, 1);
  return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

function phaseProgress(sec: number, a: number, b: number): number {
  return clamp((sec - a) / (b - a), 0, 1);
}

function polyPerimeter(pts: Pt[]): number {
  let total = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

function polyPointAt(pts: Pt[], frac: number): Pt {
  const perimeter = polyPerimeter(pts);
  let target = clamp(frac, 0, 1) * perimeter;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const seg = Math.hypot(b.x - a.x, b.y - a.y);
    if (target <= seg || i === pts.length - 1) {
      const ratio = seg > 0 ? clamp(target / seg, 0, 1) : 0;
      return { x: mix(a.x, b.x, ratio), y: mix(a.y, b.y, ratio) };
    }
    target -= seg;
  }
  return pts[0]!;
}

function polyToPath(pts: Pt[]): string {
  return (
    pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(' ') + ' Z'
  );
}

function el(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function drawFrame(sec: number): void {
  const svg = svgRef.value;
  if (!svg) {
    return;
  }
  while (svg.firstChild) {
    svg.removeChild(svg.firstChild);
  }

  // Act timings:
  // Act 1: 0.00 - 2.75s (outline tracing + anchor calibration)
  // Act 2: 2.75 - 5.15s (convergence + wordmark & lockup formation)
  // Act 3: 5.15 - 8.60s (beam projection + 6 specimen cards landing)
  // Act 4: 8.60 - 12.40s (steady showcase + gentle loop reset)
  const act1Trace = easeInOutCubic(phaseProgress(sec, 0.15, 2.35));
  const act1Snap = easeOutCubic(phaseProgress(sec, 1.85, 2.85));
  const act2Converge = easeInOutCubic(phaseProgress(sec, 2.75, 4.35));
  const act2Fill = easeOutCubic(phaseProgress(sec, 3.2, 4.6));
  const act2Word = easeOutExpo(phaseProgress(sec, 3.8, 5.1));
  const act3Beam = easeInOutCubic(phaseProgress(sec, 5.15, 6.2));
  const act3Grid = easeOutCubic(phaseProgress(sec, 5.55, 7.2));
  const act4Fade = easeInOutCubic(phaseProgress(sec, 11.45, 12.35));
  const masterAlpha = 1 - act4Fade * 0.85;

  const root = el('g', { opacity: masterAlpha.toFixed(3) });

  // Subtle architectural grid background
  const gridGroup = el('g', {
    stroke: 'var(--line)',
    'stroke-width': '0.6',
    opacity: (0.65 - act4Fade * 0.4).toFixed(3),
  });
  for (let x = 24; x < 540; x += 24) {
    gridGroup.appendChild(el('line', { x1: x, y1: 12, x2: x, y2: 196 }));
  }
  for (let y = 24; y < 196; y += 24) {
    gridGroup.appendChild(el('line', { x1: 12, y1: y, x2: 536, y2: y }));
  }
  root.appendChild(gridGroup);

  // Left architectural frame for brand mark
  const frameX = mix(24, 18, act2Converge);
  const frameY = mix(18, 22, act2Converge);
  const frameW = mix(128, 250, act2Converge);
  const frameH = mix(124, 160, act2Converge);
  root.appendChild(
    el('rect', {
      x: frameX.toFixed(1),
      y: frameY.toFixed(1),
      width: frameW.toFixed(1),
      height: frameH.toFixed(1),
      fill: 'var(--bg)',
      stroke: 'var(--line-strong)',
      'stroke-width': '1',
    }),
  );

  // Corner calibration ticks
  const tickLen = 7;
  const corners: Array<[number, number, number, number]> = [
    [frameX, frameY, 1, 1],
    [frameX + frameW, frameY, -1, 1],
    [frameX, frameY + frameH, 1, -1],
    [frameX + frameW, frameY + frameH, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    root.appendChild(
      el('path', {
        d: `M${cx} ${cy + dy * tickLen}V${cy}H${cx + dx * tickLen}`,
        fill: 'none',
        stroke: 'var(--accent)',
        'stroke-width': '1.4',
      }),
    );
  }

  // Transform NIB polygons -> locked brand badge polygons
  const badgeScale = mix(1, 2.75, act2Converge);
  const badgeTx = mix(0, 34, act2Converge);
  const badgeTy = mix(0, 36, act2Converge);

  NIB_POLYS.forEach((poly, idx) => {
    const target = MARK_POLYS[idx]!;
    const morphedPts = poly.pts.map((p, vi) => {
      const tp = target.pts[vi]!;
      const tx = badgeTx + tp.x * badgeScale;
      const ty = badgeTy + tp.y * badgeScale;
      return {
        x: mix(p.x, tx, act2Converge),
        y: mix(p.y, ty, act2Converge),
      };
    });

    const perim = polyPerimeter(morphedPts);
    const polyStart = idx * 0.14;
    const drawFrac = clamp((act1Trace - polyStart) / (1 - polyStart * 0.7), 0, 1);

    const pathD = polyToPath(morphedPts);

    // Solid fill emerges in Act 2
    if (act2Fill > 0.01) {
      root.appendChild(
        el('path', {
          d: pathD,
          fill: poly.accent ? 'var(--accent)' : 'var(--ink)',
          opacity: act2Fill.toFixed(3),
        }),
      );
    }

    // Crisp vector stroke outline
    root.appendChild(
      el('path', {
        d: pathD,
        fill: 'none',
        stroke: poly.stroke,
        'stroke-width': mix(1.4, 0.9, act2Fill).toFixed(2),
        'stroke-dasharray': perim.toFixed(1),
        'stroke-dashoffset': (perim * (1 - drawFrac)).toFixed(1),
        opacity: mix(0.95, 0.28, act2Fill).toFixed(3),
      }),
    );

    // Tracing cursor bead during Act 1
    if (drawFrac > 0.02 && drawFrac < 0.99 && sec < 2.8) {
      const tip = polyPointAt(morphedPts, drawFrac);
      root.appendChild(
        el('rect', {
          x: (tip.x - 2.2).toFixed(1),
          y: (tip.y - 2.2).toFixed(1),
          width: 4.4,
          height: 4.4,
          fill: 'var(--accent)',
        }),
      );
    }
  });

  // Anchor calibration nodes snapping in during Act 1 -> fading in Act 2
  const anchorAlpha = clamp(act1Snap * (1 - act2Converge * 0.92), 0, 1);
  if (anchorAlpha > 0.02) {
    for (const bind of ANCHOR_BINDINGS) {
      const pt = NIB_POLYS[bind.polyIdx]!.pts[bind.vertIdx]!;
      const curX = mix(pt.x + bind.dx, pt.x, act1Snap);
      const curY = mix(pt.y + bind.dy, pt.y, act1Snap);
      root.appendChild(
        el('line', {
          x1: pt.x.toFixed(1),
          y1: pt.y.toFixed(1),
          x2: curX.toFixed(1),
          y2: curY.toFixed(1),
          stroke: 'var(--accent)',
          'stroke-width': '0.9',
          'stroke-dasharray': '2 2',
          opacity: anchorAlpha.toFixed(3),
        }),
      );
      root.appendChild(
        el('rect', {
          x: (curX - 2.5).toFixed(1),
          y: (curY - 2.5).toFixed(1),
          width: 5,
          height: 5,
          fill: 'var(--bg)',
          stroke: 'var(--accent)',
          'stroke-width': '1.2',
          opacity: anchorAlpha.toFixed(3),
        }),
      );
    }
  }

  // Wordmark & metrics spec emerging in Act 2
  if (act2Word > 0.01) {
    const wmGroup = el('g', { opacity: act2Word.toFixed(3) });
    WORDMARK_LETTERS.forEach((item, idx) => {
      const lp = easeOutCubic(clamp((act2Word - idx * 0.06) / 0.55, 0, 1));
      const txt = el('text', {
        x: item.x,
        y: (78 + (1 - lp) * 7).toFixed(1),
        fill: item.accent ? 'var(--accent)' : 'var(--ink)',
        'font-family': 'var(--sans)',
        'font-size': '15',
        'font-weight': '700',
        'letter-spacing': '0.08em',
        opacity: lp.toFixed(3),
      });
      txt.textContent = item.ch;
      wmGroup.appendChild(txt);
    });

    const sub = el('text', {
      x: 162,
      y: 96,
      fill: 'var(--ink-3)',
      'font-family': 'var(--mono)',
      'font-size': '9.5',
      'letter-spacing': '0.06em',
    });
    sub.textContent = 'ICONFONT SPECIMEN';
    wmGroup.appendChild(sub);

    const metaRule = el('line', {
      x1: 36,
      y1: 136,
      x2: (36 + 214 * act2Word).toFixed(1),
      y2: 136,
      stroke: 'var(--line)',
      'stroke-width': '1',
    });
    wmGroup.appendChild(metaRule);

    const specText = el('text', {
      x: 36,
      y: 154,
      fill: 'var(--ink-2)',
      'font-family': 'var(--mono)',
      'font-size': '9.5',
    });
    specText.textContent = '24×24 GRID · U+E001–E006 · WOFF2 / SVG';
    wmGroup.appendChild(specText);
    root.appendChild(wmGroup);
  }

  // Act 3: Optical projection beam connecting mark to 6-cell specimen wall
  if (act3Beam > 0.01) {
    const bx1 = 268;
    const bx2 = mix(268, 294, act3Beam);
    root.appendChild(
      el('polygon', {
        points: `${bx1},62 ${bx2.toFixed(1)},22 ${bx2.toFixed(1)},182 ${bx1},142`,
        fill: 'var(--accent)',
        opacity: (0.08 * act3Beam).toFixed(3),
      }),
    );
    root.appendChild(
      el('line', {
        x1: bx1,
        y1: 102,
        x2: bx2.toFixed(1),
        y2: 102,
        stroke: 'var(--accent)',
        'stroke-width': '1.2',
        'stroke-dasharray': '3 3',
        opacity: (0.75 * act3Beam).toFixed(3),
      }),
    );
  }

  // Act 3 & 4: 3×2 specimen grid with continuous shared borders and active highlight sweep
  if (act3Grid > 0.01) {
    const startX = 294;
    const startY = 22;
    const cellW = 78;
    const cellH = 80;
    const highlightIdx =
      sec >= 6.8 ? Math.floor((sec - 6.8) / 0.85) % SPECIMEN_CELLS.length : -1;

    SPECIMEN_CELLS.forEach((cell, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cellProg = easeOutCubic(clamp((act3Grid - idx * 0.09) / 0.52, 0, 1));
      if (cellProg <= 0.01) {
        return;
      }
      const cx = startX + col * cellW;
      const cy = startY + row * cellH;
      const isHighlight = idx === highlightIdx;
      const dy = (1 - cellProg) * 8;

      const g = el('g', {
        transform: `translate(${cx}, ${(cy + dy).toFixed(1)})`,
        opacity: cellProg.toFixed(3),
      });

      g.appendChild(
        el('rect', {
          x: 0,
          y: 0,
          width: cellW,
          height: cellH,
          fill: isHighlight ? 'var(--accent-soft)' : 'var(--bg)',
          stroke: isHighlight ? 'var(--accent)' : 'var(--line)',
          'stroke-width': isHighlight ? '1.5' : '1',
        }),
      );

      // Specimen glyph scaled inside cell
      const glyphG = el('g', {
        transform: 'translate(27, 15) scale(1)',
        fill: 'none',
        stroke: isHighlight ? 'var(--accent)' : 'var(--ink)',
        'stroke-width': '1.7',
        'stroke-linecap': 'square',
        'stroke-linejoin': 'miter',
      });
      glyphG.appendChild(el('path', { d: cell.d }));
      if (isHighlight) {
        glyphG.appendChild(
          el('circle', {
            cx: cell.accentDot[0],
            cy: cell.accentDot[1],
            r: 1.5,
            fill: 'var(--accent)',
            stroke: 'none',
          }),
        );
      }
      g.appendChild(glyphG);

      const label = el('text', {
        x: 39,
        y: 56,
        'text-anchor': 'middle',
        fill: isHighlight ? 'var(--accent)' : 'var(--ink)',
        'font-family': 'var(--mono)',
        'font-size': '9.5',
        'font-weight': isHighlight ? '700' : '500',
      });
      label.textContent = cell.name;
      g.appendChild(label);

      const code = el('text', {
        x: 39,
        y: 69,
        'text-anchor': 'middle',
        fill: 'var(--ink-3)',
        'font-family': 'var(--mono)',
        'font-size': '8.5',
      });
      code.textContent = `U+${cell.code}`;
      g.appendChild(code);

      root.appendChild(g);
    });
  }

  svg.appendChild(root);
}

function stopLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function tick(ts: number): void {
  if (startTs === null) {
    startTs = ts;
  }
  const elapsed = (ts - startTs) % FILM_DURATION;
  drawFrame(elapsed / 1000);
  rafId = requestAnimationFrame(tick);
}

function startOrFreeze(): void {
  stopLoop();
  if (reducedMotion || document.hidden) {
    drawFrame(STILL_SEC);
    return;
  }
  startTs = null;
  rafId = requestAnimationFrame(tick);
}

function handleVisibilityChange(): void {
  startOrFreeze();
}

function handleMotionChange(event: MediaQueryListEvent): void {
  reducedMotion = event.matches;
  startOrFreeze();
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = mediaQuery.matches;
    mediaQuery.addEventListener?.('change', handleMotionChange);
  }
  document.addEventListener('visibilitychange', handleVisibilityChange);
  startOrFreeze();
});

onBeforeUnmount(() => {
  stopLoop();
  mediaQuery?.removeEventListener?.('change', handleMotionChange);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});
</script>

<template>
  <div class="brand-stage" aria-hidden="true" data-testid="home-brand-stage">
    <svg
      ref="svgRef"
      class="brand-stage-svg"
      viewBox="0 0 548 206"
      xmlns="http://www.w3.org/2000/svg"
    />
  </div>
</template>

<style scoped>
.brand-stage {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  width: 100%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.brand-stage-svg {
  width: 100%;
  height: auto;
  display: block;
}
</style>
