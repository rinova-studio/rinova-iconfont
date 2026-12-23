// Renovator Icon Font · 顶栏品牌标识三版生成脚本
// 运行：node build.mjs（在本目录或任意目录均可）。输出三版 SVG 与 index.html 预览。
// 全部图形按 10 单位一格的点阵模数构造，顶栏使用 0.2 倍缩放，即一格 = 2 CSS 像素。
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const n = (v) => {
  const s = (Math.round(v * 100) / 100).toString();
  return s === '-0' ? '0' : s;
};
const M = (x, y) => `M${n(x)} ${n(y)}`;
const L = (x, y) => `L${n(x)} ${n(y)}`;
const H = (x) => `H${n(x)}`;
const V = (y) => `V${n(y)}`;
const A = (r, x, y, sweep = 1, large = 0) => `A${n(r)} ${n(r)} 0 ${large} ${sweep} ${n(x)} ${n(y)}`;
const poly = (pts) => pts.map((p, i) => (i ? L : M)(p[0], p[1])).join('') + 'Z';
const dot = (cx, cy, r) =>
  `M${n(cx - r)} ${n(cy)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`;
const rr = (x1, y1, x2, y2, r) =>
  M(x1 + r, y1) + H(x2 - r) + A(r, x2, y1 + r) + V(y2 - r) + A(r, x2 - r, y2) + H(x1 + r) + A(r, x1, y2 - r) + V(y1 + r) + A(r, x1 + r, y1) + 'Z';
const circle = (cx, cy, r) => M(cx - r, cy) + A(r, cx + r, cy, 1, 1) + A(r, cx - r, cy, 1, 1) + 'Z';

// 斜笔：上下两端水平切平，t 为垂直笔画厚度。
function diag(xt, yt, xb, yb, t) {
  const h = (t * Math.hypot(xb - xt, yb - yt)) / Math.abs(yb - yt);
  return poly([[xt - h / 2, yt], [xt + h / 2, yt], [xb + h / 2, yb], [xb - h / 2, yb]]);
}
// v 字：顶端切平，底部平台半宽 e。
function vee(x, y, W, Ht, t, e) {
  const dx = W / 2 - e;
  const h = (t * Math.hypot(dx, Ht)) / Ht;
  const yv = y - Ht + ((W / 2 - h) / dx) * Ht;
  return poly([[x, y - Ht], [x + h, y - Ht], [x + W / 2, yv], [x + W - h, y - Ht], [x + W, y - Ht], [x + W / 2 + e, y], [x + W / 2 - e, y]]);
}

// ───────── 点阵 R ─────────
// 顶栏光学版：在 Jove 选定的 24 点正面 R 上两两合并为 12 × 12，保留竖干、上下横板、浅色右柱与阶梯斜腿的比例。
const R12 = [
  '###.#####.LL',
  '###.#####.LL',
  '###.#####.LL',
  '###.......LL',
  '###.......LL',
  '###.#####.LL',
  '###.#####.LL',
  '###.#####.LL',
  '###.........',
  '###.#####...',
  '###..#####..',
  '###...######',
];
const MOD = 10; // 一格
const DOT_R = 4.05; // 点半径 0.405 格，1x 屏下连成实面，2x 屏下可见点阵
function rDots(ox, oy) {
  let main = '';
  let light = '';
  R12.forEach((row, j) =>
    [...row].forEach((c, i) => {
      const cx = ox + (i + 0.5) * MOD;
      const cy = oy + (j + 0.5) * MOD;
      if (c === '#') main += dot(cx, cy, DOT_R);
      if (c === 'L') light += dot(cx, cy, DOT_R);
    }),
  );
  return { main, light };
}
// 一圈外围点：从 (ox, oy) 起 cells × cells 方框的四条边。
function ringSimple(ox, oy, cells, r) {
  let d = '';
  const seen = new Set();
  for (let i = 0; i < cells; i++) {
    for (const [a, b] of [[i, 0], [i, cells - 1], [0, i], [cells - 1, i]]) {
      const key = a + ',' + b;
      if (seen.has(key)) continue;
      seen.add(key);
      d += dot(ox + (a + 0.5) * MOD, oy + (b + 0.5) * MOD, r);
    }
  }
  return d;
}

// ───────── 方角几何字（A 版） ─────────
const SQ = {
  o: (x, y, P) => ({ W: P.ow, d: rr(x + P.k, y - P.xh + P.k, x + P.ow - P.k, y - P.k, P.r) }),
  e: (x, y, P) => {
    const { k, xh, r } = P;
    const W = P.ew;
    const ym = y - xh * 0.53;
    return {
      W,
      d: M(x + k, ym) + H(x + W - k) + V(y - xh + k + r) + A(r, x + W - k - r, y - xh + k, 0) + H(x + k + r) + A(r, x + k, y - xh + k + r, 0) + V(y - k - r) + A(r, x + k + r, y - k, 0) + H(x + W - P.w * 0.2),
    };
  },
  c: (x, y, P) => {
    const { k, xh, r } = P;
    const W = P.cw;
    return { W, d: M(x + W, y - xh + k) + H(x + k + r) + A(r, x + k, y - xh + k + r, 0) + V(y - k - r) + A(r, x + k + r, y - k, 0) + H(x + W) };
  },
  n: (x, y, P) => {
    const { k, xh, r } = P;
    const W = P.nw;
    return { W, d: M(x + k, y) + V(y - xh) + M(x + k, y - xh + k + r) + A(r, x + k + r, y - xh + k) + H(x + W - k - r) + A(r, x + W - k, y - xh + k + r) + V(y) };
  },
  r: (x, y, P) => {
    const { k, xh, r } = P;
    const W = P.rw;
    return { W, d: M(x + k, y) + V(y - xh) + M(x + k, y - xh + k + r) + A(r, x + k + r, y - xh + k) + H(x + W) };
  },
  a: (x, y, P) => {
    const { k, xh, r } = P;
    const W = P.aw;
    const ya = y - xh * 0.55;
    const r2 = Math.min(r, (y - k - ya) / 2);
    return {
      W,
      d: M(x + W * 0.08, y - xh + k) + H(x + W - k - r) + A(r, x + W - k, y - xh + k + r) + V(y) + M(x + W - k, ya) + H(x + k + r2) + A(r2, x + k, ya + r2, 0) + V(y - k - r2) + A(r2, x + k + r2, y - k, 0) + H(x + W - k),
    };
  },
  t: (x, y, P) => {
    const { k, xh } = P;
    const W = P.tw;
    const ts = x + P.w * 1.15;
    const rt = P.r * 0.72;
    return { W, d: M(ts, y - P.th) + V(y - k - rt) + A(rt, ts + rt, y - k, 0) + H(x + W) + M(x, y - xh + k) + H(x + W) };
  },
  v: (x, y, P) => ({ W: P.vw, f: vee(x, y, P.vw, P.xh, P.w * 0.96, P.w * 0.42) }),
  R: (x, y, P) => {
    const { k, ch, w } = P;
    const W = P.Rw;
    const yb = y - ch * 0.47;
    const rB = Math.min(P.r * 1.1, (yb - (y - ch + k)) / 2);
    const hl = w * 1.2;
    return {
      W,
      d: M(x + k, y) + V(y - ch) + M(x + k, y - ch + k) + H(x + W - k - rB) + A(rB, x + W - k, y - ch + k + rB) + V(yb - rB) + A(rB, x + W - k - rB, yb) + H(x + k),
      f: diag(x + W * 0.46, yb, x + W - hl / 2, y, w * 1.02),
    };
  },
  I: (x, y, P) => ({ W: P.w, d: M(x + P.k, y) + V(y - P.ch) }),
  F: (x, y, P) => {
    const { k, ch } = P;
    const W = P.Fw;
    return { W, d: M(x + k, y) + V(y - ch) + M(x + k, y - ch + k) + H(x + W) + M(x + k, y - ch * 0.5 + k * 0.2) + H(x + W * 0.86) };
  },
};

// ───────── 圆形几何字（B 版） ─────────
const CI = {
  o: (x, y, P) => {
    const W = P.xh + 2 * P.os;
    return { W, d: circle(x + W / 2, y - P.xh / 2, W / 2 - P.k) };
  },
  e: (x, y, P) => {
    const W = P.xh + 2 * P.os;
    const cx = x + W / 2;
    const cy = y - P.xh / 2;
    const R0 = W / 2 - P.k;
    const a = (40 * Math.PI) / 180;
    return { W, d: M(cx - R0, cy) + H(cx + R0) + A(R0, cx + R0 * Math.cos(a), cy + R0 * Math.sin(a), 0, 1) };
  },
  n: (x, y, P) => {
    const { k, xh } = P;
    const W = P.nw;
    const Rn = (W - P.w) / 2;
    const cy = y - xh - P.os + k + Rn;
    return { W, d: M(x + k, y) + V(y - xh) + M(x + k, cy) + A(Rn, x + W - k, cy, 1, 0) + V(y) };
  },
  r: (x, y, P) => {
    const { k, xh } = P;
    const Rr = (P.nw - P.w) / 2;
    const cy = y - xh - P.os + k + Rr;
    const W = P.w + Rr + P.w * 0.15;
    return { W, d: M(x + k, y) + V(y - xh) + M(x + k, cy) + A(Rr, x + k + Rr, y - xh - P.os + k, 1, 0) + H(x + W) };
  },
  a: (x, y, P) => {
    const D = P.xh + 2 * P.os;
    return { W: D, d: circle(x + D / 2, y - P.xh / 2, D / 2 - P.k) + M(x + D - P.k, y - P.xh) + V(y) };
  },
  t: (x, y, P) => {
    const W = P.tw;
    const ts = x + W * 0.42;
    return { W, d: M(ts, y - P.th) + V(y) + M(x, y - P.xh + P.k) + H(x + W) };
  },
  v: (x, y, P) => ({ W: P.vw, f: vee(x, y, P.vw, P.xh, P.w * 0.94, P.w * 0.1) }),
  R: (x, y, P) => {
    const { k, ch, w } = P;
    const W = P.Rw;
    const yb = y - ch * 0.45;
    const rb = (yb - (y - ch + k)) / 2;
    const xb = x + W - k - rb - w * 0.15;
    const hl = w * 1.25;
    return {
      W,
      d: M(x + k, y) + V(y - ch) + M(x + k, y - ch + k) + H(xb) + A(rb, xb, yb, 1, 0) + H(x + k),
      f: diag(xb - rb * 0.15, yb, x + W - hl / 2, y, w),
    };
  },
  // 第二行小号大写
  I: (x, y, P) => ({ W: P.w, d: M(x + P.k, y) + V(y - P.ch) }),
  C: (x, y, P) => {
    const D = P.ch + 2 * P.os;
    const cx = x + D / 2;
    const cy = y - P.ch / 2;
    const R0 = D / 2 - P.k;
    const a = (48 * Math.PI) / 180;
    const W = D / 2 + R0 * Math.cos(a) + P.k * 0.4;
    return { W, d: M(cx + R0 * Math.cos(a), cy - R0 * Math.sin(a)) + A(R0, cx + R0 * Math.cos(a), cy + R0 * Math.sin(a), 0, 1) };
  },
  O: (x, y, P) => {
    const D = P.ch + 2 * P.os;
    return { W: D, d: circle(x + D / 2, y - P.ch / 2, D / 2 - P.k) };
  },
  N: (x, y, P) => {
    const { k, ch, w } = P;
    const W = P.Nw;
    const h = (w * Math.hypot(W - w * 1.2, ch)) / ch;
    return { W, d: M(x + k, y) + V(y - ch) + M(x + W - k, y) + V(y - ch), f: diag(x + h / 2, y - ch, x + W - h / 2, y, w * 1.02) };
  },
  F: (x, y, P) => {
    const { k, ch } = P;
    const W = P.Fw;
    return { W, d: M(x + k, y) + V(y - ch) + M(x + k, y - ch + k) + H(x + W) + M(x + k, y - ch * 0.48) + H(x + W * 0.82) };
  },
  T: (x, y, P) => {
    const W = P.Tw;
    return { W, d: M(x, y - P.ch + P.k) + H(x + W) + M(x + W / 2, y - P.ch) + V(y) };
  },
};

function setText(font, P, str, x, y, track = 0) {
  let d = '';
  let f = '';
  let cx = x;
  let lastR = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === ' ') {
      cx += P.space + track - lastR;
      lastR = 0;
      continue;
    }
    const [l, r] = P.sb[c] || [P.w, P.w];
    cx += l;
    const g = font[c](cx, y, P);
    d += g.d || '';
    f += g.f || '';
    cx += g.W + r + track + ((P.kern || {})[c + (str[i + 1] || '')] || 0);
    lastR = r + track;
  }
  return { d, f, end: cx - lastR };
}
function measure(font, P, str) {
  return setText(font, P, str, 0, 0).end;
}
function glyphCount(str) {
  return str.replace(/ /g, '').length;
}

// ───────── 字形参数 ─────────
function sqParams(w, extra = {}) {
  const P = { xh: 50, ch: 66, w, k: w / 2, r: 15, th: 64, ow: 50, ew: 48, cw: 45, nw: 45, rw: 29, aw: 45, tw: 29, vw: 50, Rw: 50, Fw: 38, space: 26 };
  P.sb = {
    R: [w * 0.8, w * 0.1], e: [w * 0.5, w * 0.45], n: [w * 0.75, w * 0.75], o: [w * 0.5, w * 0.5], v: [w * 0.12, w * 0.12],
    a: [w * 0.5, w * 0.75], t: [w * 0.15, w * 0.3], r: [w * 0.75, w * 0.1], I: [w * 0.8, w * 0.8], c: [w * 0.5, w * 0.3], F: [w * 0.8, w * 0.2],
  };
  P.kern = { va: -w * 0.25, ov: -w * 0.15, to: -w * 0.1, Re: -w * 0.1, Fo: -w * 0.35 };
  return Object.assign(P, extra);
}

// ───────── 三版 ─────────
const BRAND = { tile: '#33599a', dot: '#fff', light: '#bacae4' };
function svgWrap(id, W, Hh, pxH, label, body, style) {
  const scale = pxH / Hh;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="rv-${id}" viewBox="0 0 ${n(W)} ${n(Hh)}" width="${n(W * scale)}" height="${n(pxH)}" role="img" aria-label="${label}">
<title>${label}</title>
<style>${style}</style>
${body}
</svg>`;
}
const commonStyle = (id) =>
  `svg.rv-${id}:root{color-scheme:light dark}.rv-${id} .t{fill:var(--rv-tile,${BRAND.tile})}.rv-${id} .d{fill:var(--rv-dot,${BRAND.dot})}.rv-${id} .l{fill:var(--rv-dot-soft,${BRAND.light})}` +
  `.rv-${id} .ink{color:var(--rv-ink,#171c26)}.rv-${id} .sub{color:var(--rv-sub,#576477)}.rv-${id} .acc{color:var(--rv-accent,#33599a)}` +
  `@media (prefers-color-scheme:dark){.rv-${id} .ink{color:var(--rv-ink,#eef2f8)}.rv-${id} .sub{color:var(--rv-sub,#b0bed2)}.rv-${id} .acc{color:var(--rv-accent,#91b6f4)}}`;
const inkGroup = (cls, t, w) =>
  `<g class="${cls}">${t.d ? `<path d="${t.d}" fill="none" stroke="currentColor" stroke-width="${n(w)}" stroke-linejoin="miter"/>` : ''}${t.f ? `<path d="${t.f}" fill="currentColor"/>` : ''}</g>`;

// A 版 · 印版横排：16 × 16 点阵屏，外围一圈半透明点作框，方角几何字一行排开。
function buildA() {
  const T = 180;
  const PB = sqParams(11.5);
  const PL = sqParams(8, { r: 14 });
  const base = T / 2 + PB.ch / 2; // 大写居中于方块
  const x0 = T + 56;
  const t1 = setText(SQ, PB, 'Renovator', x0, base);
  const t2 = setText(SQ, PL, 'Icon Font', t1.end + 34, base);
  const W = t2.end + 2;
  const R = rDots(30, 30);
  const ringD = ringSimple(10, 10, 16, DOT_R * 0.78);
  const body = `<rect class="t" width="${T}" height="${T}"/>
<path class="d" opacity=".42" d="${ringD}"/>
<path class="d" d="${R.main}"/><path class="l" d="${R.light}"/>
${inkGroup('ink', t1, PB.w)}
${inkGroup('sub', t2, PL.w)}`;
  return { W, H: T, px: 36, svg: (px = 36) => svgWrap('a', W, T, px, 'Renovator Icon Font', body, commonStyle('a')) };
}

// B 版 · 铭牌叠排：外围点阵落在方块之外成为一圈光晕，右侧两行字与方块上下对齐。
function buildB() {
  const S = 200;
  const ch1 = 80;
  const PB = { xh: 58, ch: ch1, w: 12.5, k: 6.25, os: 1.6, th: 76, nw: 50, tw: 30, vw: 56, Rw: 54, space: 28 };
  PB.sb = { R: [10, 1], e: [4.5, 4], n: [9, 9], o: [4.5, 4.5], v: [0.5, 0.5], a: [4.5, 9], t: [1, 2.5], r: [9, 0] };
  PB.kern = { va: -3, ov: -2, to: -2, Re: -2 };
  const PS = { ch: 40, w: 7, k: 3.5, os: 1, Nw: 33, Fw: 25, Tw: 29, space: 22 };
  PS.sb = { I: [3, 3], C: [2.5, 1], O: [2.5, 2.5], N: [3.5, 3.5], F: [3.5, 1], T: [0.5, 0.5] };
  const x0 = S + 46;
  const top = 20;
  const base1 = top + ch1;
  const base2 = S - 20;
  const t1 = setText(CI, PB, 'Renovator', x0, base1);
  const target = t1.end - x0;
  const nat = measure(CI, PS, 'ICON FONT');
  const gaps = glyphCount('ICON FONT') - 1 + 1; // 含空格两侧
  const track = (target - nat) / gaps;
  const t2 = setText(CI, PS, 'ICON FONT', x0, base2, track);
  const W = Math.max(t1.end, t2.end) + 2;
  const R = rDots(40, 40);
  const halo = ringSimple(0, 0, 20, DOT_R * 0.8);
  const body = `<path class="acc" fill="currentColor" opacity=".55" d="${halo}"/>
<rect class="t" x="20" y="20" width="160" height="160"/>
<path class="d" d="${R.main}"/><path class="l" d="${R.light}"/>
${inkGroup('ink', t1, PB.w)}
${inkGroup('sub', t2, PS.w)}`;
  return { W, H: S, px: 40, svg: (px = 40) => svgWrap('b', W, S, px, 'Renovator Icon Font', body, commonStyle('b')) };
}

// C 版 · 点阵连写：外围点阵离开方块，延展为同一节距的 5 × 7 点阵字标。
const M57 = {
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  N: ['#...#', '#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
};
function matrixText(str, col0, row0, r) {
  let d = '';
  let col = col0;
  for (const c of str) {
    if (c === ' ') {
      col += 2;
      continue;
    }
    const g = M57[c];
    g.forEach((row, j) => [...row].forEach((v, i) => v === '#' && (d += dot((col + i + 0.5) * MOD, (row0 + j + 0.5) * MOD, r))));
    col += g[0].length + 1;
  }
  return { d, end: col - 1 };
}
function buildC() {
  const T = 160;
  const R = rDots(20, 20);
  const row0 = 5; // 7 行字占第 5–11 格，与方块 16 格的中线相差半格
  const rw = 4.6; // 字标点略大于方块内点，单点笔画在 1x 屏仍保持足够墨色
  const w1 = matrixText('RENOVATOR', 19, row0, rw);
  const w2 = matrixText('ICON FONT', w1.end + 3, row0, rw);
  const W = w2.end * MOD;
  const body = `<rect class="t" width="${T}" height="${T}"/>
<path class="d" d="${R.main}"/><path class="l" d="${R.light}"/>
<path class="ink" fill="currentColor" d="${w1.d}"/>
<path class="acc" fill="currentColor" d="${w2.d}"/>`;
  return { W, H: T, px: 32, svg: (px = 32) => svgWrap('c', W, T, px, 'Renovator Icon Font', body, commonStyle('c')) };
}

const variants = [
  { id: 'a', file: 'renovator-a-plate.svg', name: 'A · 印版横排', ...buildA() },
  { id: 'b', file: 'renovator-b-nameplate.svg', name: 'B · 铭牌叠排', ...buildB() },
  { id: 'c', file: 'renovator-c-matrix.svg', name: 'C · 点阵连写', ...buildC() },
];
for (const v of variants) writeFileSync(join(here, v.file), v.svg() + '\n');

if (process.argv.includes('--report')) for (const v of variants) console.log(v.id, n(v.W), v.H, 'px', v.px, '→ width', n((v.W * v.px) / v.H));

// ───────── 预览页 ─────────
// 原 24 点正面 R（Jove 已选稿），仅用于小尺寸对照。
const R24 = [
  ...Array(6).fill('######..#########..LLLLL'),
  ...Array(5).fill('######.............LLLLL'),
  ...Array(6).fill('######..#########..LLLLL'),
  '######..................', '######..................',
  '######..#########.......', '######....#########.....', '######.....#########....',
  '######......##########..', '######.......##########.',
];
function tile24() {
  let main = '';
  let light = '';
  R24.forEach((row, j) => [...row].forEach((c, i) => {
    const cx = -73.6 + i * 6.4;
    const cy = -73.6 + j * 6.4;
    if (c === '#') main += dot(cx, cy, 2.736);
    if (c === 'L') light += dot(cx, cy, 2.736);
  }));
  return `<svg viewBox="-102 -102 204 204" width="36" height="36" aria-hidden="true"><rect x="-102" y="-102" width="204" height="204" fill="${BRAND.tile}"/><path fill="#fff" d="${main}"/><path fill="${BRAND.light}" d="${light}"/></svg>`;
}
function tile12() {
  const R = rDots(20, 20);
  return `<svg viewBox="0 0 160 160" width="36" height="36" aria-hidden="true"><rect width="160" height="160" fill="${BRAND.tile}"/><path fill="#fff" d="${R.main}"/><path fill="${BRAND.light}" d="${R.light}"/></svg>`;
}
function grid(W, Hh) {
  let d = '';
  for (let x = 0; x <= W; x += MOD) d += M(x, 0) + V(Hh);
  for (let y = 0; y <= Hh; y += MOD) d += M(0, y) + H(W);
  return `<svg class="grid" viewBox="0 0 ${n(W)} ${Hh}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>`;
}
const inline = (v, px) => v.svg(px).replace(/^<svg /, '<svg focusable="false" ');

const copy = {
  a: {
    idea: '外围点阵收进蓝底，和 R 一起组成 18 格点阵屏；方角几何字一行排开，Renovator 粗、Icon Font 细。',
    why: '最稳妥。字形的方角圆折取自 R 的横板与竖干，字重对比代替颜色区分主次。',
  },
  b: {
    idea: '外围点阵退到蓝底之外，成为一圈品牌蓝光晕；圆形几何字两行叠排，上下对齐蓝底。',
    why: '最紧凑。ICON FONT 按上行宽度双端对齐，形成铭牌式的方块轮廓，窄屏也能完整保留。',
  },
  c: {
    idea: '外围点阵离开方块，以同一 2px 节距排成 5 × 7 点阵字标，整个标识是一块连续的点阵。',
    why: '辨识度最强，语气最技术。小字依赖 2x 屏才能看清点，1x 屏读作细等线大写。',
  },
};
const facts = {
  a: ['收进蓝底，42% 白点成框', '方角几何，大小写混排', '36px 高 · 约 230px 宽', '30px 高 · 约 192px'],
  b: ['退到蓝底外，55% 品牌蓝光晕', '圆形几何 + 宽距小型大写', '40px 高 · 约 158px 宽', '34px 高 · 约 134px'],
  c: ['延展成字标本身', '5 × 7 点阵大写', '32px 高 · 约 244px 宽', '26px 高 · 约 198px'],
};
const mobilePx = { a: 30, b: 34, c: 26 };

const icon = {
  half: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor"/></svg>',
  basket: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 9h16l-1.6 10H5.6Z"/><path d="M9 9l3-5 3 5"/></svg>',
  menu: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
};
function mast(v, scheme, mobile = false) {
  const px = mobile ? mobilePx[v.id] : v.px;
  return `<header class="mast ${scheme}${mobile ? ' narrow' : ''}">
<a class="brand" href="#${v.id}" aria-label="Renovator Icon Font 首页">${inline(v, px)}</a>
${mobile ? '' : '<nav aria-label="主导航"><button class="active" type="button">图标广场</button><button type="button">项目管理</button><button type="button">平台管理</button></nav>'}
<div class="grow"></div>
<button class="plain" type="button" aria-label="图标篮">${mobile ? icon.basket : '<span>图标篮</span>'}<b class="count">3</b></button>
<button class="icon" type="button" aria-label="外观">${icon.half}</button>
<button class="plain" type="button" aria-label="个人中心"><span class="avatar">米</span>${mobile ? '' : '<span>米娜</span>'}</button>
${mobile ? `<button class="icon" type="button" aria-label="站点导航">${icon.menu}</button>` : ''}
</header>`;
}
const ladder = [24, 28, 32, 36, 40, 48];
function section(v) {
  const c = copy[v.id];
  const f = facts[v.id];
  const big = 4; // 构造图一格 = 8px
  return `<section class="variant" id="${v.id}" aria-labelledby="h-${v.id}">
<div class="vhead"><h2 id="h-${v.id}">${v.name}</h2><a class="file" href="${v.file}" download>下载 SVG</a><a class="file" href="${v.file}" target="_blank" rel="noopener">单独打开</a></div>
<p class="idea">${c.idea}${c.why}</p>
<div class="stage">
<figure><figcaption>浅色 · 桌面</figcaption><div class="wide">${mast(v, 'light')}</div></figure>
<figure><figcaption>深色 · 桌面</figcaption><div class="wide">${mast(v, 'dark')}</div></figure>
<div class="phones">
<figure><figcaption>浅色 · 390 手机</figcaption><div class="phone">${mast(v, 'light', true)}</div></figure>
<figure><figcaption>深色 · 390 手机</figcaption><div class="phone">${mast(v, 'dark', true)}</div></figure>
</div>
</div>
<div class="detail">
<div class="ladder light" role="group" aria-label="${v.name} 浅色尺寸阶梯">${ladder.map((p) => `<div><span>${p}</span>${inline(v, p)}</div>`).join('')}</div>
<div class="ladder dark" role="group" aria-label="${v.name} 深色尺寸阶梯">${ladder.map((p) => `<div><span>${p}</span>${inline(v, p)}</div>`).join('')}</div>
<div class="build light"><div class="art" style="max-width:${n(v.W * 0.2 * big)}px">${inline(v, v.H * 0.2 * big)}${grid(v.W, v.H)}</div></div>
<dl class="facts"><div><dt>外围点阵</dt><dd>${f[0]}</dd></div><div><dt>字形</dt><dd>${f[1]}</dd></div><div><dt>桌面顶栏</dt><dd>${f[2]}</dd></div><div><dt>手机顶栏</dt><dd>${f[3]}</dd></div></dl>
</div>
</section>`;
}

const css = `*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;font:14px/1.6 "Helvetica Neue",Arial,"PingFang SC",sans-serif;color:#171c26;background:#f5f8fb;-webkit-font-smoothing:antialiased}
::selection{background:#33599a;color:#fff}
.light{--bg:#fff;--ink:#171c26;--muted:#576477;--line:#dce3ed;--well:#f5f8fb;--accent:#33599a;--rv-ink:#171c26;--rv-sub:#576477;--rv-accent:#33599a}
.dark{color-scheme:dark;--bg:#13171f;--ink:#eef2f8;--muted:#b0bed2;--line:#313c50;--well:#1a202b;--accent:#91b6f4;--rv-ink:#eef2f8;--rv-sub:#b0bed2;--rv-accent:#91b6f4}
body[data-tone="1"] .light{--accent:#ac4933;--line:#e7ded7}
body[data-tone="2"] .light{--accent:#2e6b5b;--line:#dce6e0}
body[data-tone="1"] .dark{--bg:#191715;--accent:#f5a58e;--line:#3e3835}
body[data-tone="2"] .dark{--bg:#131917;--accent:#86c5b4;--line:#35453f}
.top{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid #dce3ed}
.top .in{max-width:1280px;margin:0 auto;padding:14px 32px;display:flex;align-items:center;gap:24px;flex-wrap:wrap}
.top h1{font-size:17px;margin:0;font-weight:650;letter-spacing:-.2px}
.top .state{color:#576477;font-size:13px}
.top .grow{flex:1}
.seg{display:inline-flex;border:1px solid #dce3ed}
.seg button{font:inherit;font-size:13px;border:0;background:#fff;color:#576477;padding:6px 12px;cursor:pointer;min-height:32px}
.seg button+button{border-left:1px solid #dce3ed}
.seg button[aria-pressed=true]{background:#33599a;color:#fff}
.seg button:focus-visible,.file:focus-visible,.toc a:focus-visible,.mast :focus-visible{outline:2px solid #33599a;outline-offset:2px}
.toc{display:flex;gap:4px}
.toc a{color:#33599a;text-decoration:none;padding:6px 10px;font-size:13px}
.toc a:hover{background:#eef3fa}
main{max-width:1280px;margin:0 auto;padding:28px 32px 80px}
.lead{max-width:72ch;color:#3c4758;margin:0 0 28px}
.lead b{color:#171c26}
.variant{background:#fff;border:1px solid #dce3ed;padding:28px 32px 32px;margin-bottom:28px;scroll-margin-top:72px}
.vhead{display:flex;align-items:baseline;gap:16px}
.vhead h2{font-size:22px;margin:0;letter-spacing:-.3px;font-weight:650;flex:1}
.file{color:#33599a;font-size:13px;text-underline-offset:3px}
.idea{color:#3c4758;margin:8px 0 22px;max-width:75ch}
figure{margin:0;min-width:0}
figcaption{font-size:12px;color:#576477;margin:0 0 6px}
.stage{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;min-width:0}
.wide{overflow-x:auto}
.wide .mast{min-width:940px}
.tablewrap{overflow-x:auto}
.phones{display:grid;grid-template-columns:repeat(2,390px);gap:24px;margin-top:4px}
.phone{width:390px;border:1px solid #dce3ed;overflow:hidden}
.mast{height:66px;display:flex;align-items:center;gap:8px;padding:0 40px;background:var(--bg);color:var(--ink);border-top:3px solid var(--accent);border-bottom:1px solid var(--line);font-size:13px;overflow:hidden}
.mast.narrow{padding:0 8px;gap:2px}
.mast .brand{display:inline-flex;align-items:center;flex:none;margin-right:32px;color:inherit}
.mast.narrow .brand{margin-right:0}
.mast .brand svg{display:block}
.mast nav{display:flex;height:100%;gap:4px}
.mast button{font:inherit;display:inline-flex;align-items:center;gap:7px;border:0;background:transparent;color:inherit;min-height:36px;padding:0 13px;font-weight:500;cursor:pointer}
.mast nav button{height:100%;font-size:14px;padding:0 18px;color:var(--muted);font-weight:550}
.mast nav .active{color:var(--accent);box-shadow:inset 0 -3px var(--accent)}
.mast .grow{flex:1}
.mast .icon{width:36px;padding:0;justify-content:center}
.mast.narrow .plain{padding:0 6px}
.mast .count{color:var(--accent);background:color-mix(in srgb,var(--accent) 9%,var(--bg));padding:2px 6px;font:12px "SF Mono",Menlo,monospace}
.mast .avatar{display:inline-grid;place-items:center;width:30px;height:30px;background:color-mix(in srgb,var(--accent) 9%,var(--bg));color:var(--accent);font-weight:600}
.detail{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;margin-top:26px;padding-top:22px;border-top:1px solid #dce3ed}
.ladder{display:flex;flex-wrap:wrap;overflow-x:auto;align-items:flex-end;gap:18px 26px;padding:16px 18px;background:var(--bg);color:var(--ink);grid-column:1}
.ladder div{display:grid;gap:6px;justify-items:start}
.ladder span{font:11px "SF Mono",Menlo,monospace;color:var(--muted)}
.ladder svg{display:block}
.build{grid-column:1/-1;background:var(--bg);border:1px solid var(--line);padding:28px}
.art{position:relative;width:100%}
.art>svg:first-child{display:block;width:100%;height:auto}
.grid{position:absolute;inset:0;width:100%;height:100%;color:#33599a;opacity:0;transition:opacity .2s;pointer-events:none}
body.show-grid .grid{opacity:.22}
.facts{order:-1;margin:0 0 4px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 24px;font-size:13px}
.facts dt{color:#576477;font-size:12px}
.facts dd{margin:2px 0 0}
@media (max-width:700px){.facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
.compare{background:#fff;border:1px solid #dce3ed;padding:28px 32px}
.compare h2{font-size:18px;margin:0 0 6px;font-weight:650}
.compare p{color:#3c4758;max-width:75ch;margin:0 0 18px}
.optic{display:flex;gap:40px;align-items:center;flex-wrap:wrap}
.optic figure{display:grid;gap:8px;justify-items:start}
.optic .pair{display:flex;gap:14px;align-items:center;padding:14px 16px;background:var(--bg)}
.optic .zoom svg{width:144px;height:144px}
table{border-collapse:collapse;width:100%;font-size:13px;margin-top:22px}
th,td{text-align:left;padding:10px 12px;border-top:1px solid #dce3ed;vertical-align:top}
thead th{color:#576477;font-weight:500;border-top:0}
tbody th{font-weight:600;white-space:nowrap}
@media (max-width:1000px){main{padding:20px 16px 60px}.variant,.compare{padding:20px 16px}.detail{grid-template-columns:minmax(0,1fr)}.phones{grid-template-columns:390px;overflow-x:auto}.top .in{padding:12px 16px}}
@media (max-width:440px){.phones{grid-template-columns:minmax(0,1fr)}.phone{width:100%}.optic .zoom svg{width:112px;height:112px}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.grid{transition:none}}`;

const js = `const b=document.body;
document.querySelectorAll('[data-tone]').forEach(btn=>btn.addEventListener('click',()=>{b.dataset.tone=btn.dataset.tone;document.querySelectorAll('[data-tone]').forEach(x=>x.setAttribute('aria-pressed',x===btn))}));
const g=document.querySelector('#gridToggle');g.addEventListener('click',()=>{const on=b.classList.toggle('show-grid');g.setAttribute('aria-pressed',on)});
document.querySelectorAll('.mast a.brand').forEach(a=>a.addEventListener('click',e=>e.preventDefault()));`;

const html = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Renovator Icon Font · 顶栏品牌标识三版</title>
<style>${css}</style></head>
<body data-tone="0">
<div class="top"><div class="in">
<h1>Renovator Icon Font · 顶栏品牌标识</h1><span class="state">评审稿，未替换正式产品</span>
<nav class="toc" aria-label="方案">${variants.map((v) => `<a href="#${v.id}">${v.name}</a>`).join('')}<a href="#compare">对照</a></nav>
<div class="grow"></div>
<div class="seg" role="group" aria-label="产品配色"><button type="button" data-tone="0" aria-pressed="true">蓝</button><button type="button" data-tone="1" aria-pressed="false">陶土</button><button type="button" data-tone="2" aria-pressed="false">青绿</button></div>
<div class="seg"><button type="button" id="gridToggle" aria-pressed="false">构造网格</button></div>
</div></div>
<main>
<p class="lead">三版都把<b>蓝底点阵 R、外围点阵和 Renovator Icon Font 字标</b>合在一份 SVG 里，按同一个 10 单位模数构造，顶栏中一格恰好是 2px。切换配色只改变顶栏强调色，标识保持品牌蓝；深浅色由页面变量驱动，单独打开 SVG 时跟随系统外观。打开“构造网格”可查看对齐关系。</p>
${variants.map(section).join('\n')}
<section class="compare light" id="compare" aria-labelledby="h-compare">
<h2 id="h-compare">顶栏光学版 R</h2>
<p>原稿 24 × 24 点在 36px 高时节距只有 1.1px，点与点糊成灰色纹理。三版统一改用两两合并的 12 × 12 光学版：竖干、上下横板、浅色右柱和阶梯斜腿的关系不变，节距变为 2px，高分屏上能看清每个点。首页大图和页签图标仍可沿用原稿。</p>
<div class="optic">
<figure><figcaption>实际尺寸 36px：原稿 / 光学版</figcaption><div class="pair">${tile24()}${tile12()}</div></figure>
<figure><figcaption>放大 4 倍：原稿 / 光学版</figcaption><div class="pair zoom">${tile24()}${tile12()}</div></figure>
</div>
<div class="tablewrap"><table><thead><tr><th scope="col"></th>${variants.map((v) => `<th scope="col">${v.name}</th>`).join('')}</tr></thead><tbody>
<tr><th scope="row">外围点阵</th>${variants.map((v) => `<td>${facts[v.id][0]}</td>`).join('')}</tr>
<tr><th scope="row">字形</th>${variants.map((v) => `<td>${facts[v.id][1]}</td>`).join('')}</tr>
<tr><th scope="row">桌面顶栏</th>${variants.map((v) => `<td>${facts[v.id][2]}</td>`).join('')}</tr>
<tr><th scope="row">手机顶栏</th>${variants.map((v) => `<td>${facts[v.id][3]}</td>`).join('')}</tr>
<tr><th scope="row">取舍</th>${variants.map((v) => `<td>${copy[v.id].why}</td>`).join('')}</tr>
</tbody></table></div>
</section>
</main>
<script>${js}</script>
</body></html>
`;
writeFileSync(join(here, 'index.html'), html);
