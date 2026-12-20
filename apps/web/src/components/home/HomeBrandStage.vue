<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

/* =========================================================================
   首页右上角品牌动效终稿：《聚焦成形 · 完整字标版》（Focus & Form v2）
   四幕连续长镜头 · 总长 12400 ms（t=0 与 t=12.4s 数学无缝闭合）
   第一幕 有序扫描 (0.00-2.55s) -> 第二幕 从笔尖到 R (2.55-4.95s)
   -> 第三幕 展开品牌全名 (4.95-8.45s, 停留 2.2s) -> 第四幕 回到图标 (8.45-12.40s)
   ========================================================================= */
const FILM_DURATION = 12400;
const STILL_SEC = 7.35;

const ICON_PATHS: Record<string, string> = {
  plus: 'M10 3H14V10H21V14H14V21H10V14H3V10H10Z',
  layers:
    'M1 7L12 1L23 7L12 13ZM1 12L4 10.5L12 15L20 10.5L23 12L12 18ZM1 17L4 15.5L12 20L20 15.5L23 17L12 23Z',
  home: 'M2 10L12 1L22 10V22H15V14H9V22H2Z',
  grid: 'M3 3H11V11H3ZM13 3H21V11H13ZM3 13H11V21H3ZM13 13H21V21H13Z',
  star: 'M12 1L15 8L23 9L17 15L19 23L12 19L5 23L7 15L1 9L9 8Z',
  heart: 'M12 22L3 13C-4 5 6 -2 12 6C18 -2 28 5 21 13Z',
  play: 'M5 2L22 12L5 22Z',
  pause: 'M5 3H10V21H5ZM14 3H19V21H14Z',
  folder: 'M2 4H10L13 7H22V20H2Z',
  bookmark: 'M5 2H19V22L12 17L5 22Z',
  bolt: 'M13 1H20L14 10H21L6 24L10 14H3Z',
  cloud: 'M6 20C-1 20 -1 10 5 9C6 0 19 1 19 10C25 10 26 20 18 20Z',
  user: 'M7 7A5 5 0 1 1 17 7A5 5 0 1 1 7 7M2 22C2 10 22 10 22 22Z',
  flag: 'M4 2H21L17 8L21 14H7V22H4Z',
  moon: 'M21 15C17 25 2 23 2 12C2 7 5 3 10 2C6 11 13 18 21 15Z',
  diamond: 'M1 9L6 3H18L23 9L12 22Z',
  arrow: 'M2 11H17L11 5L13 3L22 12L13 21L11 19L17 13H2Z',
  refresh: 'M21 3V11H13L16 8A6 6 0 1 0 18 14H21A9 9 0 1 1 18 6Z',
  search:
    'M2 10A8 8 0 1 1 16.5 14.5L22 20L20 22L14.5 16.5A8 8 0 0 1 2 10M5 10A5 5 0 1 0 15 10A5 5 0 1 0 5 10',
  download: 'M11 2H13V12L17 8L19 10L12 17L5 10L7 8L11 12ZM3 18H21V21H3Z',
  copy: 'M3 2H16V5H6V16H3ZM8 8H22V22H8ZM11 11V19H19V11Z',
};

type Point = [number, number];
type Poly = [Point, Point, Point, Point];

const NIB_POLYS: Poly[] = [
  [[1.5, 2.7], [8.2, 9.4], [10.9, 16.0], [5.6, 18.8]],
  [[2.7, 1.5], [18.8, 5.6], [16.0, 10.9], [9.4, 8.2]],
  [[11.2, 9.35], [13.05, 11.2], [11.2, 13.05], [9.35, 11.2]],
  [[12.2, 17.6], [17.6, 12.2], [19.4, 14.0], [14.0, 19.4]],
  [[15.4, 20.2], [20.2, 15.4], [22.6, 17.8], [17.8, 22.6]],
];

const MARK_POLYS: Poly[] = [
  [[0.0, 0.0], [6.0, 0.0], [6.0, 24.0], [0.0, 24.0]],
  [[8.0, 0.0], [17.0, 0.0], [17.0, 5.0], [8.0, 5.0]],
  [[19.0, 0.0], [24.0, 0.0], [24.0, 17.0], [19.0, 17.0]],
  [[8.0, 12.0], [17.0, 12.0], [17.0, 17.0], [8.0, 17.0]],
  [[11.0, 19.0], [19.0, 19.0], [24.0, 24.0], [16.0, 24.0]],
];

const ANCHOR_BINDINGS: ReadonlyArray<[number, number, boolean]> = [
  [0, 0, false],
  [0, 3, false],
  [1, 1, false],
  [2, 0, true],
  [2, 2, true],
  [3, 0, false],
  [3, 1, false],
  [4, 2, false],
];

const GRID_COLS = [60, 120, 180, 240, 300, 360, 420];
const GRID_ROWS = [60, 120, 180];
const SPECIMEN_KEYS: Array<string | null> = [
  'grid', 'layers', 'plus', 'star', 'heart', 'play', 'pause',
  'folder', 'bookmark', 'bolt', null, 'cloud', 'user', 'flag',
  'moon', 'diamond', 'arrow', 'refresh', 'search', 'download', 'copy',
];

interface SpecimenCell {
  id: number;
  col: number;
  row: number;
  x: number;
  y: number;
  key: string;
}

const SPECIMEN_CELLS: SpecimenCell[] = [];
for (let r = 0; r < 3; r++) {
  for (let c = 0; c < 7; c++) {
    const idx = r * 7 + c;
    const key = SPECIMEN_KEYS[idx];
    if (!key) continue;
    SPECIMEN_CELLS.push({ id: idx, col: c, row: r, x: GRID_COLS[c]!, y: GRID_ROWS[r]!, key });
  }
}

interface WordmarkLetter {
  ch: string;
  wx: number;
  wy: number;
  weight: number;
  bold: boolean;
  targetCell: number;
  wave: number;
  order: number;
}

const WORDMARK_LETTERS: WordmarkLetter[] = [
  { ch: 'i', wx: 145, wy: 134, weight: 600, bold: true, targetCell: 0, wave: 0, order: 0 },
  { ch: 'n', wx: 160, wy: 134, weight: 600, bold: true, targetCell: 7, wave: 0, order: 1 },
  { ch: 'o', wx: 181, wy: 134, weight: 600, bold: true, targetCell: 1, wave: 0, order: 2 },
  { ch: 'v', wx: 201, wy: 134, weight: 600, bold: true, targetCell: 8, wave: 0, order: 3 },
  { ch: 'a', wx: 220, wy: 134, weight: 600, bold: true, targetCell: 2, wave: 0, order: 4 },
  { ch: 'I', wx: 251, wy: 134, weight: 400, bold: false, targetCell: 9, wave: 1, order: 0 },
  { ch: 'c', wx: 265, wy: 134, weight: 400, bold: false, targetCell: 3, wave: 1, order: 1 },
  { ch: 'o', wx: 284, wy: 134, weight: 400, bold: false, targetCell: 17, wave: 1, order: 2 },
  { ch: 'n', wx: 304, wy: 134, weight: 400, bold: false, targetCell: 4, wave: 1, order: 3 },
  { ch: 'f', wx: 320, wy: 134, weight: 400, bold: false, targetCell: 11, wave: 2, order: 0 },
  { ch: 'o', wx: 335, wy: 134, weight: 400, bold: false, targetCell: 5, wave: 2, order: 1 },
  { ch: 'n', wx: 356, wy: 134, weight: 400, bold: false, targetCell: 12, wave: 2, order: 2 },
  { ch: 't', wx: 373, wy: 134, weight: 400, bold: false, targetCell: 6, wave: 2, order: 3 },
];

const CELL_BY_ID = new Map(SPECIMEN_CELLS.map((c) => [c.id, c]));
const BOUND_CELL_IDS = new Set(WORDMARK_LETTERS.map((l) => l.targetCell));

const REG_CROSSES: ReadonlyArray<[number, number]> = [
  [150, 90], [210, 90], [270, 90], [330, 90],
  [150, 150], [210, 150], [270, 150], [330, 150],
];

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerpNum = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothStep = (t: number, a: number, b: number) => {
  const k = clamp01((t - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const quintOut = (t: number, a: number, b: number) => {
  const k = clamp01((t - a) / (b - a));
  return 1 - Math.pow(1 - k, 4.2);
};
const quintInOut = (t: number, a: number, b: number) => {
  const k = clamp01((t - a) / (b - a));
  return k < 0.5 ? 16 * k * k * k * k * k : 1 - Math.pow(-2 * k + 2, 5) / 2;
};

interface FocusState {
  t: number;
  lx: number;
  ly: number;
  loupeAlpha: number;
  vernierAngle: number;
  freeIconAlpha: number;
  gridBgOpacity: number;
  crossAlpha: number;
  cx: number;
  cy: number;
  scale: number;
  morphProgress: number;
  fillAlpha: number;
  strokeAlpha: number;
  draftReveal: number;
  railAlpha: number;
  tractionAlpha: number;
  slitAlpha: number;
  tangentAlpha: number;
  typeGuideAlpha: number;
}

interface StageRefs {
  gridBg: Element;
  gridIcons: Map<number, Element>;
  crosses: Element;
  draftRails: Element;
  typeGuides: Element;
  loupeGlass: Element;
  clipCircle: Element;
  glassBg: Element;
  glassBevel: Element;
  zoomNeighbors: Element;
  loupeRim: Element;
  rimMain: Element;
  rimVernier: Element;
  rimBrackets: Element;
  facets: Element[];
  nibSlit: Element;
  nibTangents: Element;
  tanL: Element;
  tanDotL: Element;
  tanR: Element;
  tanDotR: Element;
  tractionLines: Element[];
  tractionGroup: Element;
  anchorsGroup: Element;
  anchorRects: Element[];
  letterWraps: Element[];
  letterTexts: Element[];
  letterIcons: Element[];
}

const stageRoot = ref<HTMLElement | null>(null);
const uid = `ff-${Math.random().toString(36).slice(2, 7)}`;

let filmElapsed = 0;
let filmStatic = false;
let filmRaf = 0;
let filmLastNow = 0;
let stageRefs: StageRefs | null = null;
let reducedMedia: MediaQueryList | null = null;

function computeFocusState(sec: number): FocusState {
  const t = filmStatic ? STILL_SEC : sec;

  let lx = 56;
  let ly = 120;
  let loupeAlpha = 0;
  let vernierAngle = -18;
  if (!filmStatic) {
    if (t < 0.96) {
      const k = quintInOut(t, 0.0, 0.96);
      lx = lerpNum(56, 274, k);
      ly = lerpNum(120, 114, smoothStep(t, 0.25, 0.96));
      loupeAlpha = 0.96 * smoothStep(t, 0.0, 0.28);
      vernierAngle = lerpNum(-18, -10, k);
    } else if (t < 1.18) {
      lx = 274;
      ly = 114;
      loupeAlpha = 0.96;
      vernierAngle = -10;
    } else if (t < 1.78) {
      const k = quintOut(t, 1.18, 1.78);
      lx = lerpNum(274, 240, k);
      ly = lerpNum(114, 120, k);
      loupeAlpha = 0.96;
      vernierAngle = lerpNum(-10, 0, k);
    } else if (t < 2.52) {
      lx = 240;
      ly = 120;
      loupeAlpha = 0.96;
      vernierAngle = 0;
    } else if (t < 3.32) {
      const kExit = quintInOut(t, 2.52, 3.32);
      lx = lerpNum(240, 446, kExit);
      ly = 120;
      loupeAlpha = 0.96 * (1 - smoothStep(t, 2.75, 3.30));
      vernierAngle = lerpNum(0, 14, kExit);
    }
  }

  const focusDim = smoothStep(t, 1.55, 2.35);
  const wordmarkDim = smoothStep(t, 5.10, 6.00);
  const restoreBg = smoothStep(t, 9.25, 10.65);

  let freeIconAlpha = 0.42;
  let gridBgOpacity = 1.0;
  let crossAlpha = 0.26;
  if (filmStatic) {
    freeIconAlpha = 0.065;
    gridBgOpacity = 0.48;
    crossAlpha = 0.09;
  } else if (t < 5.10) {
    freeIconAlpha = lerpNum(0.42, 0.11, focusDim);
    gridBgOpacity = lerpNum(1.0, 0.85, focusDim);
    crossAlpha = lerpNum(0.26, 0.14, focusDim);
  } else if (t < 9.25) {
    freeIconAlpha = lerpNum(0.11, 0.065, wordmarkDim);
    gridBgOpacity = lerpNum(0.85, 0.48, wordmarkDim);
    crossAlpha = lerpNum(0.14, 0.09, wordmarkDim);
  } else {
    freeIconAlpha = lerpNum(0.065, 0.42, restoreBg);
    gridBgOpacity = lerpNum(0.48, 1.0, restoreBg);
    crossAlpha = lerpNum(0.09, 0.26, restoreBg);
  }

  const baseScale = 0.85;
  const zoomScale = 2.55;
  const soloMarkScale = 3.80;
  const lockupScale = 1.56;
  const lockupCx = 116;
  const lockupCy = 115.28;

  let cx = 240;
  let cy = 120;
  let scale = baseScale;
  if (filmStatic) {
    cx = lockupCx;
    cy = lockupCy;
    scale = lockupScale;
  } else if (t < 2.55) {
    scale = lerpNum(baseScale, zoomScale, quintInOut(t, 1.48, 2.25));
  } else if (t < 4.95) {
    scale = lerpNum(zoomScale, soloMarkScale, quintInOut(t, 2.65, 3.65));
  } else if (t < 10.25) {
    const shiftLeft = quintInOut(t, 4.95, 6.00);
    cx = lerpNum(240, lockupCx, shiftLeft);
    cy = lerpNum(120, lockupCy, shiftLeft);
    scale = lerpNum(soloMarkScale, lockupScale, shiftLeft);
  } else {
    const moveBack = quintInOut(t, 10.25, 11.10);
    const shrinkBack = quintInOut(t, 10.55, 11.78);
    cx = lerpNum(lockupCx, 240, moveBack);
    cy = lerpNum(lockupCy, 120, moveBack);
    scale = lerpNum(lockupScale, baseScale, shrinkBack);
  }

  const pullForward = quintInOut(t, 2.95, 4.35);
  const foldReturn = quintInOut(t, 10.55, 11.75);
  const morphProgress = filmStatic ? 1 : pullForward * (1 - foldReturn);

  const toDraft = smoothStep(t, 1.55, 2.20);
  const toSolid = smoothStep(t, 3.92, 4.42);
  const backToIcon = smoothStep(t, 10.65, 11.75);

  let fillAlpha: number;
  let strokeAlpha: number;
  if (filmStatic) {
    fillAlpha = 1.0;
    strokeAlpha = 0.0;
  } else if (t < 3.92) {
    fillAlpha = lerpNum(0.42, 0.14, toDraft);
    strokeAlpha = toDraft;
  } else if (t < 10.55) {
    fillAlpha = lerpNum(0.14, 1.0, toSolid);
    strokeAlpha = 1 - toSolid;
  } else {
    fillAlpha = lerpNum(1.0, 0.42, backToIcon);
    const kRet = clamp01((t - 10.55) / 1.15);
    strokeAlpha = kRet <= 0 || kRet >= 1 ? 0 : Math.sin(kRet * Math.PI) * 0.62;
  }

  const draftRevealForward = smoothStep(t, 1.75, 2.35) * (1 - smoothStep(t, 4.22, 4.60));
  const draftRevealReturn = smoothStep(t, 10.50, 10.85) * (1 - smoothStep(t, 11.45, 11.78)) * 0.78;
  const draftReveal = filmStatic ? 0 : Math.max(draftRevealForward, draftRevealReturn);

  const railAlpha = filmStatic
    ? 0
    : smoothStep(t, 2.65, 3.15) * (1 - smoothStep(t, 4.25, 4.65)) * 0.50;

  const tractionForward = smoothStep(t, 2.95, 3.30) * (1 - smoothStep(t, 4.18, 4.55)) * 0.65;
  const tractionReturn = smoothStep(t, 10.58, 10.90) * (1 - smoothStep(t, 11.45, 11.75)) * 0.48;
  const tractionAlpha = filmStatic ? 0 : Math.max(tractionForward, tractionReturn);

  const slitAlpha = filmStatic
    ? 0
    : smoothStep(t, 1.65, 2.15) * (1 - smoothStep(t, 3.00, 3.55));

  const tangentAlpha = filmStatic
    ? 0
    : smoothStep(t, 1.88, 2.38) * (1 - smoothStep(t, 2.95, 3.45)) * 0.78;

  const typeGuideAlpha = filmStatic
    ? 0
    : smoothStep(t, 5.20, 5.65) * (1 - smoothStep(t, 6.25, 6.75)) * 0.42;

  return {
    t, lx, ly, loupeAlpha, vernierAngle,
    freeIconAlpha, gridBgOpacity, crossAlpha,
    cx, cy, scale, morphProgress, fillAlpha, strokeAlpha,
    draftReveal, railAlpha, tractionAlpha, slitAlpha, tangentAlpha, typeGuideAlpha,
  };
}

function polyPointAt(polyIdx: number, vertIdx: number, st: FocusState): Point {
  const sPt = NIB_POLYS[polyIdx]![vertIdx]!;
  const tPt = MARK_POLYS[polyIdx]![vertIdx]!;
  let ux = st.morphProgress;
  let uy = st.morphProgress;

  if (!filmStatic && st.t >= 2.92 && st.t <= 4.45) {
    const stagger = polyIdx * 0.042;
    const w = clamp01((st.t - (2.95 + stagger)) / (1.32 - stagger * 0.35));
    if (polyIdx === 0) {
      uy = smoothStep(w, 0.0, 0.86);
      ux = smoothStep(w, 0.14, 1.0);
    } else if (polyIdx === 4) {
      ux = uy = smoothStep(w, 0.04, 0.98);
    } else {
      ux = smoothStep(w, 0.0, 0.85);
      uy = smoothStep(w, 0.15, 1.0);
    }
  }

  const gx = lerpNum(sPt[0], tPt[0], ux);
  const gy = lerpNum(sPt[1], tPt[1], uy);
  return [st.cx + (gx - 12) * st.scale, st.cy + (gy - 12) * st.scale];
}

function drawFocusFrame(): void {
  const R = stageRefs;
  if (!R) return;
  const st = computeFocusState(filmElapsed / 1000);

  R.gridBg.setAttribute('opacity', st.gridBgOpacity.toFixed(3));
  R.crosses.setAttribute('opacity', st.crossAlpha.toFixed(3));
  R.draftRails.setAttribute('opacity', st.railAlpha.toFixed(3));
  R.typeGuides.setAttribute('opacity', st.typeGuideAlpha.toFixed(3));

  const settledCellAlpha = new Map<number, number>();
  if (!filmStatic && st.t >= 8.40) {
    WORDMARK_LETTERS.forEach((l) => {
      const start = 8.45 + l.wave * 0.24 + l.order * 0.055;
      const end = start + 1.02;
      const k = quintInOut(st.t, start, end);
      const handoff = smoothStep(k, 0.80, 1.0);
      settledCellAlpha.set(l.targetCell, lerpNum(0.065, 0.42, handoff));
    });
  }

  R.gridIcons.forEach((el, cellId) => {
    let op = st.freeIconAlpha;
    if (!filmStatic && st.t >= 8.40 && BOUND_CELL_IDS.has(cellId)) {
      op = settledCellAlpha.get(cellId) ?? 0.065;
    }
    el.setAttribute('opacity', op.toFixed(3));
  });

  R.loupeGlass.setAttribute('opacity', st.loupeAlpha.toFixed(3));
  R.loupeRim.setAttribute('opacity', st.loupeAlpha.toFixed(3));
  if (st.loupeAlpha > 0.002) {
    const lxStr = st.lx.toFixed(2);
    const lyStr = st.ly.toFixed(2);
    R.clipCircle.setAttribute('cx', lxStr);
    R.clipCircle.setAttribute('cy', lyStr);
    R.glassBg.setAttribute('cx', lxStr);
    R.glassBg.setAttribute('cy', lyStr);
    R.glassBevel.setAttribute('cx', lxStr);
    R.glassBevel.setAttribute('cy', lyStr);

    const z = 2.15;
    R.zoomNeighbors.setAttribute(
      'transform',
      `translate(${(st.lx * (1 - z)).toFixed(2)} ${(st.ly * (1 - z)).toFixed(2)}) scale(${z})`,
    );

    R.rimMain.setAttribute('cx', lxStr);
    R.rimMain.setAttribute('cy', lyStr);
    R.rimVernier.setAttribute('cx', lxStr);
    R.rimVernier.setAttribute('cy', lyStr);
    R.rimVernier.setAttribute('transform', `rotate(${st.vernierAngle.toFixed(2)} ${lxStr} ${lyStr})`);
    R.rimBrackets.setAttribute('transform', `translate(${lxStr} ${lyStr})`);
  }

  WORDMARK_LETTERS.forEach((l, idx) => {
    const wrap = R.letterWraps[idx]!;
    const textEl = R.letterTexts[idx]!;
    const iconEl = R.letterIcons[idx]!;
    const target = CELL_BY_ID.get(l.targetCell)!;

    if (filmStatic) {
      wrap.setAttribute('opacity', '1');
      wrap.setAttribute('transform', 'translate(0 0)');
      textEl.setAttribute('opacity', '1');
      iconEl.setAttribute('opacity', '0');
      return;
    }

    if (st.t < 5.15) {
      wrap.setAttribute('opacity', '0');
      return;
    }

    if (st.t < 8.45) {
      const revealStart = 5.20 + idx * 0.048;
      const k = quintOut(st.t, revealStart, revealStart + 0.42);
      const dx = lerpNum(-10, 0, k);
      wrap.setAttribute('opacity', k.toFixed(3));
      wrap.setAttribute('transform', `translate(${dx.toFixed(2)} 0)`);
      textEl.setAttribute('opacity', '1');
      iconEl.setAttribute('opacity', '0');
      return;
    }

    const start = 8.45 + l.wave * 0.24 + l.order * 0.055;
    const end = start + 1.02;
    const k = quintInOut(st.t, start, end);

    if (k <= 0) {
      wrap.setAttribute('opacity', '1');
      wrap.setAttribute('transform', 'translate(0 0)');
      textEl.setAttribute('opacity', '1');
      iconEl.setAttribute('opacity', '0');
    } else if (k >= 1) {
      wrap.setAttribute('opacity', '0');
    } else {
      const kx = smoothStep(k, 0.0, 0.74);
      const ky = smoothStep(k, 0.22, 1.0);
      const curX = lerpNum(l.wx, target.x, kx);
      const curY = lerpNum(l.wy - 9, target.y, ky);
      const dx = curX - l.wx;
      const dy = curY - (l.wy - 9);

      const letterOp = 1 - smoothStep(k, 0.18, 0.62);
      const morphIconOp = smoothStep(k, 0.30, 0.72) * (1 - smoothStep(k, 0.80, 1.0)) * 0.65;

      wrap.setAttribute('opacity', '1');
      wrap.setAttribute('transform', `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`);
      textEl.setAttribute('opacity', letterOp.toFixed(3));
      iconEl.setAttribute('opacity', morphIconOp.toFixed(3));
    }
  });

  const liveVerts: Point[][] = [];
  for (let i = 0; i < 5; i++) {
    const pts = [0, 1, 2, 3].map((v) => polyPointAt(i, v, st));
    liveVerts.push(pts);
    const d = `M${pts[0]![0].toFixed(2)} ${pts[0]![1].toFixed(2)}L${pts[1]![0].toFixed(2)} ${pts[1]![1].toFixed(2)}L${pts[2]![0].toFixed(2)} ${pts[2]![1].toFixed(2)}L${pts[3]![0].toFixed(2)} ${pts[3]![1].toFixed(2)}Z`;
    const el = R.facets[i]!;
    const isAccentFacet = i === 2;
    const colorVar = isAccentFacet ? 'var(--accent)' : 'var(--ink)';
    const strokeVar = st.strokeAlpha > 0.002 && st.t < 4.1 && i === 0 ? 'var(--accent)' : colorVar;
    el.setAttribute('d', d);
    el.setAttribute('fill', colorVar);
    el.setAttribute(
      'fill-opacity',
      (isAccentFacet ? Math.max(st.fillAlpha, st.strokeAlpha * 0.34) : st.fillAlpha).toFixed(3),
    );
    el.setAttribute('stroke', strokeVar);
    el.setAttribute('stroke-width', (1.42 * st.strokeAlpha).toFixed(2));
    el.setAttribute('stroke-opacity', st.strokeAlpha.toFixed(3));
  }

  R.nibSlit.setAttribute('opacity', st.slitAlpha.toFixed(3));
  if (st.slitAlpha > 0.002) {
    const sx1 = st.cx + (2.0 - 12) * st.scale;
    const sy1 = st.cy + (2.0 - 12) * st.scale;
    const slitEnd = lerpNum(9.6, 2.2, smoothStep(st.t, 2.95, 3.55));
    const sx2 = st.cx + (slitEnd - 12) * st.scale;
    const sy2 = st.cy + (slitEnd - 12) * st.scale;
    R.nibSlit.setAttribute('x1', sx1.toFixed(2));
    R.nibSlit.setAttribute('y1', sy1.toFixed(2));
    R.nibSlit.setAttribute('x2', sx2.toFixed(2));
    R.nibSlit.setAttribute('y2', sy2.toFixed(2));
  }

  R.nibTangents.setAttribute('opacity', st.tangentAlpha.toFixed(3));
  if (st.tangentAlpha > 0.002) {
    const lw = liveVerts[0]![3]!;
    const rw = liveVerts[1]![1]!;
    const tLen = 6.5 * (st.scale / 2.55);
    R.tanL.setAttribute('x1', (lw[0] - tLen).toFixed(2));
    R.tanL.setAttribute('y1', (lw[1] - tLen).toFixed(2));
    R.tanL.setAttribute('x2', (lw[0] + tLen).toFixed(2));
    R.tanL.setAttribute('y2', (lw[1] + tLen).toFixed(2));
    R.tanDotL.setAttribute('cx', (lw[0] - tLen).toFixed(2));
    R.tanDotL.setAttribute('cy', (lw[1] - tLen).toFixed(2));

    R.tanR.setAttribute('x1', (rw[0] - tLen).toFixed(2));
    R.tanR.setAttribute('y1', (rw[1] - tLen).toFixed(2));
    R.tanR.setAttribute('x2', (rw[0] + tLen).toFixed(2));
    R.tanR.setAttribute('y2', (rw[1] + tLen).toFixed(2));
    R.tanDotR.setAttribute('cx', (rw[0] + tLen).toFixed(2));
    R.tanDotR.setAttribute('cy', (rw[1] + tLen).toFixed(2));
  }

  R.anchorsGroup.setAttribute('opacity', st.draftReveal.toFixed(3));
  R.tractionGroup.setAttribute('opacity', st.tractionAlpha.toFixed(3));
  if (st.draftReveal > 0.002 || st.tractionAlpha > 0.002) {
    ANCHOR_BINDINGS.forEach(([pIdx, vIdx], aIdx) => {
      const cur = liveVerts[pIdx]![vIdx]!;
      const rect = R.anchorRects[aIdx]!;
      rect.setAttribute('x', (cur[0] - 2.4).toFixed(2));
      rect.setAttribute('y', (cur[1] - 2.4).toFixed(2));

      const origNib = NIB_POLYS[pIdx]![vIdx]!;
      const ox = st.cx + (origNib[0] - 12) * st.scale;
      const oy = st.cy + (origNib[1] - 12) * st.scale;
      const line = R.tractionLines[aIdx]!;
      line.setAttribute('x1', ox.toFixed(2));
      line.setAttribute('y1', oy.toFixed(2));
      line.setAttribute('x2', cur[0].toFixed(2));
      line.setAttribute('y2', cur[1].toFixed(2));
    });
  }
}

function filmStep(now: number): void {
  filmRaf = 0;
  if (filmStatic || !stageRefs) return;
  if (filmLastNow) {
    const dt = Math.min(100, Math.max(0, now - filmLastNow));
    filmElapsed = (filmElapsed + dt) % FILM_DURATION;
  }
  filmLastNow = now;
  drawFocusFrame();
  filmRaf = requestAnimationFrame(filmStep);
}

function ensureFilmLoop(): void {
  if (filmRaf) {
    cancelAnimationFrame(filmRaf);
    filmRaf = 0;
  }
  filmLastNow = 0;
  if (stageRefs && !document.hidden && !filmStatic) {
    filmRaf = requestAnimationFrame(filmStep);
  }
}

function onReducedChange(): void {
  filmStatic = Boolean(reducedMedia?.matches);
  drawFocusFrame();
  ensureFilmLoop();
}

onMounted(() => {
  const el = stageRoot.value;
  if (!el) return;
  reducedMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  filmStatic = reducedMedia.matches;

  stageRefs = {
    gridBg: el.querySelector('.ffGridBg')!,
    gridIcons: new Map(
      Array.from(el.querySelectorAll<HTMLElement>('.ffGridIcon')).map((node) => [
        Number(node.dataset.cell),
        node,
      ]),
    ),
    crosses: el.querySelector('.ffCrosses')!,
    draftRails: el.querySelector('.ffDraftRails')!,
    typeGuides: el.querySelector('.ffTypeGuides')!,
    loupeGlass: el.querySelector('.ffLoupeGlass')!,
    clipCircle: el.querySelector('.ffClipCircle')!,
    glassBg: el.querySelector('.ffGlassBg')!,
    glassBevel: el.querySelector('.ffGlassBevel')!,
    zoomNeighbors: el.querySelector('.ffLoupeZoomNeighbors')!,
    loupeRim: el.querySelector('.ffLoupeRim')!,
    rimMain: el.querySelector('.ffRimMain')!,
    rimVernier: el.querySelector('.ffRimVernier')!,
    rimBrackets: el.querySelector('.ffRimBrackets')!,
    facets: Array.from(el.querySelectorAll('.ffFacet')),
    nibSlit: el.querySelector('.ffNibSlit')!,
    nibTangents: el.querySelector('.ffNibTangents')!,
    tanL: el.querySelector('.ffTanL')!,
    tanDotL: el.querySelector('.ffTanDotL')!,
    tanR: el.querySelector('.ffTanR')!,
    tanDotR: el.querySelector('.ffTanDotR')!,
    tractionLines: Array.from(el.querySelectorAll('.ffTractionRails line')),
    tractionGroup: el.querySelector('.ffTractionRails')!,
    anchorsGroup: el.querySelector('.ffAnchors')!,
    anchorRects: Array.from(el.querySelectorAll('.ffAnchors rect')),
    letterWraps: Array.from(el.querySelectorAll('.ffLetterWrap')),
    letterTexts: Array.from(el.querySelectorAll('.ffLetterWrap text')),
    letterIcons: Array.from(el.querySelectorAll('.ffLetterWrap .ffLetterMorphIcon')),
  };

  drawFocusFrame();
  ensureFilmLoop();

  reducedMedia.addEventListener('change', onReducedChange);
  document.addEventListener('visibilitychange', ensureFilmLoop);
});

onBeforeUnmount(() => {
  if (filmRaf) {
    cancelAnimationFrame(filmRaf);
    filmRaf = 0;
  }
  stageRefs = null;
  reducedMedia?.removeEventListener('change', onReducedChange);
  document.removeEventListener('visibilitychange', ensureFilmLoop);
});
</script>

<template>
  <div ref="stageRoot" class="focus-stage" aria-hidden="true" data-testid="home-brand-stage">
    <svg viewBox="0 0 480 240" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <defs>
        <pattern :id="`${uid}-grid`" width="30" height="30" patternUnits="userSpaceOnUse">
          <path d="M30 0H0V30" fill="none" stroke="var(--line)" stroke-width="0.72" opacity="0.62" />
        </pattern>
        <pattern :id="`${uid}-sub`" width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M8 0H0V8" fill="none" stroke="var(--accent)" stroke-width="0.55" opacity="0.16" />
        </pattern>
        <clipPath :id="`${uid}-clip`">
          <circle class="ffClipCircle" cx="112" cy="120" r="44" />
        </clipPath>
      </defs>

      <rect class="ffGridBg" x="-160" y="-40" width="800" height="320" :fill="`url(#${uid}-grid)`" />

      <g class="ffCrosses" stroke="var(--ink-2)" stroke-width="0.8" opacity="0.26" fill="none">
        <path
          v-for="([cx, cy], idx) in REG_CROSSES"
          :key="idx"
          :d="`M${cx - 2.6} ${cy}H${cx + 2.6}M${cx} ${cy - 2.6}V${cy + 2.6}`"
        />
      </g>

      <g class="ffNeighbors">
        <g
          v-for="item in SPECIMEN_CELLS"
          :key="item.id"
          class="ffGridIcon"
          :data-cell="item.id"
          :transform="`translate(${item.x - 10.2} ${item.y - 10.2}) scale(0.85)`"
        >
          <path :d="ICON_PATHS[item.key]" fill="var(--ink)" />
        </g>
      </g>

      <g class="ffDraftRails" stroke="var(--accent)" stroke-width="0.75" opacity="0" fill="none">
        <line x1="148" y1="74.4" x2="332" y2="74.4" stroke-dasharray="2 3" />
        <line x1="148" y1="165.6" x2="332" y2="165.6" stroke-dasharray="2 3" />
        <line x1="194.4" y1="36" x2="194.4" y2="204" stroke-dasharray="2 3" />
        <line x1="285.6" y1="36" x2="285.6" y2="204" stroke-dasharray="2 3" />
        <rect x="194.4" y="74.4" width="91.2" height="91.2" stroke-dasharray="3 2" opacity="0.65" />
      </g>

      <g class="ffTypeGuides" stroke="var(--accent)" stroke-width="0.7" opacity="0" fill="none">
        <line x1="97" y1="134" x2="383" y2="134" stroke-dasharray="2 3" />
        <line x1="97" y1="110" x2="383" y2="110" stroke-dasharray="2 4" opacity="0.55" />
      </g>

      <g class="ffLoupeGlass" :clip-path="`url(#${uid}-clip)`" opacity="0">
        <circle class="ffGlassBg" cx="112" cy="120" r="44" fill="var(--bg)" />
        <rect x="0" y="0" width="480" height="240" :fill="`url(#${uid}-sub)`" />
        <g class="ffLoupeZoomNeighbors" opacity="0.62">
          <g
            v-for="item in SPECIMEN_CELLS"
            :key="`z-${item.id}`"
            :transform="`translate(${item.x - 10.2} ${item.y - 10.2}) scale(0.85)`"
          >
            <path :d="ICON_PATHS[item.key]" fill="var(--ink)" />
          </g>
        </g>
        <circle class="ffGlassBevel" cx="112" cy="120" r="42.5" fill="none" stroke="var(--accent)" stroke-width="3.2" opacity="0.13" />
      </g>

      <g class="ffTractionRails" stroke="var(--accent)" stroke-width="0.85" stroke-dasharray="2 2" opacity="0" fill="none">
        <line v-for="(_, idx) in ANCHOR_BINDINGS" :key="`tr-${idx}`" x1="240" y1="120" x2="240" y2="120" />
      </g>

      <g class="ffWordmark">
        <g v-for="(l, idx) in WORDMARK_LETTERS" :key="`wm-${idx}`" class="ffLetterWrap" opacity="0">
          <text
            :x="l.wx.toFixed(1)"
            :y="l.wy"
            text-anchor="middle"
            fill="var(--ink)"
            :fill-opacity="l.bold ? '1' : '0.84'"
            font-family='"Helvetica Neue","PingFang SC",-apple-system,sans-serif'
            font-size="33"
            :font-weight="l.weight"
            letter-spacing="-0.015em"
          >
            {{ l.ch }}
          </text>
          <g
            class="ffLetterMorphIcon"
            opacity="0"
            :transform="`translate(${(l.wx - 10.2).toFixed(1)} ${(l.wy - 19).toFixed(1)}) scale(0.85)`"
          >
            <path :d="ICON_PATHS[CELL_BY_ID.get(l.targetCell)!.key]" fill="var(--ink)" />
          </g>
        </g>
      </g>

      <g class="ffProtagonist">
        <path v-for="(_, i) in NIB_POLYS" :key="`f-${i}`" class="ffFacet" stroke-linejoin="miter" />
        <line class="ffNibSlit" stroke="var(--accent)" stroke-width="1.25" stroke-linecap="round" opacity="0" />
        <g class="ffNibTangents" stroke="var(--accent)" stroke-width="0.85" opacity="0" fill="none">
          <line class="ffTanL" />
          <circle class="ffTanDotL" r="1.7" fill="var(--bg)" />
          <line class="ffTanR" />
          <circle class="ffTanDotR" r="1.7" fill="var(--bg)" />
        </g>
      </g>

      <g class="ffAnchors" opacity="0">
        <rect
          v-for="([, , isAcc], idx) in ANCHOR_BINDINGS"
          :key="`anc-${idx}`"
          width="4.8"
          height="4.8"
          :fill="isAcc ? 'var(--accent)' : 'var(--bg)'"
          stroke="var(--accent)"
          stroke-width="1.35"
        />
      </g>

      <g class="ffLoupeRim" opacity="0" fill="none">
        <circle class="ffRimMain" cx="112" cy="120" r="44" stroke="var(--ink)" stroke-width="1.25" />
        <circle class="ffRimVernier" cx="112" cy="120" r="48.5" stroke="var(--accent)" stroke-width="1" stroke-dasharray="18 14 6 14" />
        <g class="ffRimBrackets" stroke="var(--accent)" stroke-width="1.15">
          <path d="M-52 -42V-52H-42M42 -52H52V-42M-52 42V52H-42M42 52H52V42" />
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.focus-stage {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 242px;
  border-left: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg-subtle) 68%, var(--bg));
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  isolation: isolate;
}

.focus-stage svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

@media (max-width: 800px) {
  .focus-stage {
    border-left: 0;
    border-top: 1px solid var(--line);
    min-height: 212px;
  }
}

@media (max-width: 500px) {
  .focus-stage {
    min-height: 184px;
  }
}
</style>
