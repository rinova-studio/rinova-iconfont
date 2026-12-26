import { z } from 'zod';
import { composeTransformMatrix, isIdentityMatrix, matrixToSvgString } from './transform.js';

// 手动微调的参数，全部相对同一张基准图。界面即时预览和服务端保存共用这一份算法。
export const iconTuneSchema = z.object({
  stroke: z.number().min(1.1, '线条粗细需在 1.1–2.6 之间').max(2.6, '线条粗细需在 1.1–2.6 之间'),
  radius: z.number().min(0, '边角圆润需在 0–3 之间').max(3, '边角圆润需在 0–3 之间'),
  scale: z.number().min(85, '整体大小需在 85–115 之间').max(115, '整体大小需在 85–115 之间'),
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  flip: z.boolean(),
}).strict();
export type IconTune = z.infer<typeof iconTuneSchema>;

export const TUNE_STROKE_MIN = 1.1;
export const TUNE_STROKE_MAX = 2.6;
// 填充图形没有线宽，按推荐描边作为起点，只能在此基础上加粗。
export const TUNE_FILL_STROKE = 1.75;

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const HIDDEN = new Set(['defs', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'filter']);
const PAINT = ['fill', 'stroke', 'stroke-width'] as const;
type Paint = Partial<Record<(typeof PAINT)[number], string>>;
type Attributes = Map<string, string>;

// 只处理已净化并重新序列化的 SVG，属性一律是双引号。
const TAG = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;

function readAttributes(source: string): Attributes {
  return new Map([...source.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(m => [m[1]!, m[2]!]));
}

function readStyle(attrs: Attributes): Attributes {
  return new Map((attrs.get('style') ?? '').split(';').flatMap((rule): [string, string][] => {
    const at = rule.indexOf(':');
    return at > 0 ? [[rule.slice(0, at).trim(), rule.slice(at + 1).trim()]] : [];
  }));
}

// 行内样式优先于属性，改写时先移走同名样式。
function setPaint(attrs: Attributes, values: Record<string, string>) {
  const style = readStyle(attrs);
  for (const [name, value] of Object.entries(values)) {
    style.delete(name);
    attrs.set(name, value);
  }
  if (attrs.has('style')) {
    const rest = [...style].map(([name, value]) => name + ':' + value).join(';');
    if (rest) attrs.set('style', rest);
    else attrs.delete('style');
  }
}

const painted = (value: string | undefined) => !!value && value !== 'none' && value !== 'transparent';

// 按绘制顺序访问可见图形，并带上继承后的填充、描边与线宽。返回新标签时替换原标签。
function eachShape(svg: string, visit: (tag: string, attrs: Attributes, paint: Paint) => string | void): string {
  const stack: { paint: Paint; hidden: boolean; renamed?: string }[] = [{ paint: {}, hidden: false }];
  return svg.replace(TAG, (whole, closing: string, tag: string, source: string, empty: string) => {
    if (closing) {
      const renamed = stack.length > 1 ? stack.pop()!.renamed : undefined;
      return renamed ? '</' + renamed + '>' : whole;
    }
    const parent = stack.at(-1)!;
    const attrs = readAttributes(source);
    const style = readStyle(attrs);
    const paint = { ...parent.paint };
    for (const name of PAINT) {
      const value = style.get(name) ?? attrs.get(name);
      if (value) paint[name] = value;
    }
    const hidden = parent.hidden || HIDDEN.has(tag);
    if (!empty) stack.push({ paint, hidden });
    if (hidden || !SHAPES.has(tag)) return whole;
    const next = visit(tag, attrs, paint);
    if (!next) return whole;
    if (!empty && next !== tag) stack.at(-1)!.renamed = next;
    return '<' + next + [...attrs].map(([name, value]) => ` ${name}="${value}"`).join('') + (empty ? '/>' : '>');
  });
}

// 以占比最多的描边宽度作为当前粗细。没有描边时返回 undefined，说明图形由填充面组成。
export function dominantStroke(svg: string): number | undefined {
  const widths = new Map<number, number>();
  eachShape(svg, (_tag, _attrs, paint) => {
    if (!painted(paint.stroke)) return;
    const width = Number.parseFloat(paint['stroke-width'] ?? '1');
    if (width > 0) widths.set(width, (widths.get(width) ?? 0) + 1);
  });
  return [...widths].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export function baseTune(svg: string): IconTune {
  const width = dominantStroke(svg) ?? TUNE_FILL_STROKE;
  const stroke = Math.min(TUNE_STROKE_MAX, Math.max(TUNE_STROKE_MIN, Math.round(width * 100) / 100));
  return { stroke, radius: 0, scale: 100, rotate: 0, flip: false };
}

export function sameTune(a: IconTune, b: IconTune): boolean {
  return a.stroke === b.stroke && a.radius === b.radius && a.scale === b.scale && a.rotate === b.rotate && a.flip === b.flip;
}

// 都以当前看到的方向为准。已经旋转 90° 或 270° 时，水平翻转要同时换到对侧角度。
export function rotateTune(tune: IconTune): IconTune {
  return { ...tune, rotate: ((tune.rotate + 90) % 360) as IconTune['rotate'] };
}
export function flipTune(tune: IconTune): IconTune {
  return { ...tune, rotate: ((360 - tune.rotate) % 360) as IconTune['rotate'], flip: !tune.flip };
}

type Point = [number, number];
type Segment = { type: 'L'; to: Point } | { type: 'raw'; text: string; to: Point };
interface Subpath { start: Point; segments: Segment[]; closed: boolean }

const PARAMS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const num = (value: number) => String(Number(value.toFixed(3)));
const list = (values: number[]) => values.map(num).join(' ');

// 圆弧的两个标志位可以紧挨着后面的数字书写，需要逐个字符读取。
function readNumbers(text: string, arc: boolean): number[] | undefined {
  const values: number[] = [];
  let at = 0;
  while (at < text.length) {
    if (/[\s,]/.test(text[at]!)) { at++; continue; }
    const flag = arc && (values.length % 7 === 3 || values.length % 7 === 4);
    const match = flag ? /^[01]/.exec(text.slice(at)) : /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(text.slice(at));
    if (!match) return undefined;
    values.push(Number(match[0]));
    at += match[0].length;
  }
  return values;
}

// 统一成绝对坐标。直线单独保留，曲线与圆弧只换算坐标，不改变形状。无法识别时返回 undefined，保持原样。
function parsePath(d: string): Subpath[] | undefined {
  const paths: Subpath[] = [];
  let at: Point = [0, 0];
  let current: Subpath | undefined;
  let control: { type: 'C' | 'Q'; point: Point } | undefined;
  if (/[^\s,\d.+\-eMmLlHhVvCcSsQqTtAaZz]/.test(d)) return undefined;
  for (const [, letter, body] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const type = letter!.toUpperCase();
    const relative = letter !== type;
    const size = PARAMS[type]!;
    const values = readNumbers(body!, type === 'A');
    if (!values || (size ? !values.length || values.length % size : values.length)) return undefined;
    if (type === 'Z') {
      if (!current) return undefined;
      current.closed = true;
      at = current.start;
      current = undefined;
      control = undefined;
      continue;
    }
    for (let i = 0; i < values.length; i += size) {
      const v = values.slice(i, i + size);
      const point = (n: number): Point => [v[n]! + (relative ? at[0] : 0), v[n + 1]! + (relative ? at[1] : 0)];
      const command = type === 'M' && i ? 'L' : type;
      if (command === 'M') {
        at = point(0);
        current = { start: at, segments: [], closed: false };
        paths.push(current);
        control = undefined;
        continue;
      }
      if (!current) {
        current = { start: at, segments: [], closed: false };
        paths.push(current);
      }
      const mirrored = (kind: 'C' | 'Q'): Point => control?.type === kind
        ? [2 * at[0] - control.point[0], 2 * at[1] - control.point[1]] : at;
      let segment: Segment;
      let next: typeof control;
      switch (command) {
        case 'H': segment = { type: 'L', to: [v[0]! + (relative ? at[0] : 0), at[1]] }; break;
        case 'V': segment = { type: 'L', to: [at[0], v[0]! + (relative ? at[1] : 0)] }; break;
        case 'C':
        case 'S': {
          const first = command === 'C' ? point(0) : mirrored('C');
          const second = point(command === 'C' ? 2 : 0);
          const to = point(command === 'C' ? 4 : 2);
          segment = { type: 'raw', text: 'C' + list([...first, ...second, ...to]), to };
          next = { type: 'C', point: second };
          break;
        }
        case 'Q':
        case 'T': {
          const first = command === 'Q' ? point(0) : mirrored('Q');
          const to = point(command === 'Q' ? 2 : 0);
          segment = { type: 'raw', text: 'Q' + list([...first, ...to]), to };
          next = { type: 'Q', point: first };
          break;
        }
        case 'A': {
          const to = point(5);
          segment = { type: 'raw', text: 'A' + list([...v.slice(0, 5), ...to]), to };
          break;
        }
        default: segment = { type: 'L', to: point(0) };
      }
      current.segments.push(segment);
      control = next;
      at = segment.to;
    }
  }
  return paths;
}

const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const toward = (from: Point, to: Point, length: number): Point => {
  const total = distance(from, to) || 1;
  return [from[0] + ((to[0] - from[0]) * length) / total, from[1] + ((to[1] - from[1]) * length) / total];
};

// 只在两段直线相接处倒圆角。每侧最多占用线段的一半，短边不会被吃掉。
function roundSubpath({ start, segments, closed }: Subpath, radius: number): string {
  const points: Point[] = [start, ...segments.map(segment => segment.to)];
  const straight = segments.map(segment => segment.type === 'L');
  if (closed && distance(points.at(-1)!, start) > 0.001) {
    points.push(start);
    straight.push(true);
  }
  const count = straight.length;
  const corner = (index: number) => {
    const before = index === 0 ? count - 1 : index - 1;
    if ((!closed && index === 0) || (!closed && index === count) || !straight[before] || !straight[index % count]) return;
    const at = points[index]!;
    const from = points[before]!;
    const to = points[(index % count) + 1]!;
    const size = Math.min(radius, distance(from, at) / 2, distance(at, to) / 2);
    const cross = (at[0] - from[0]) * (to[1] - at[1]) - (at[1] - from[1]) * (to[0] - at[0]);
    if (size < 0.05 || Math.abs(cross) < 1e-6) return;
    return { enter: toward(at, from, size), at, leave: toward(at, to, size) };
  };
  if (!count) return 'M' + list(start) + (closed ? 'Z' : '');
  const first = closed ? corner(0) : undefined;
  let result = 'M' + list(first?.leave ?? start);
  for (let i = 1; i <= count; i++) {
    const segment = segments[i - 1];
    const last = i === count;
    if (last && closed) {
      if (first) result += 'L' + list(first.enter) + 'Q' + list([...first.at, ...first.leave]);
      else if (segment) result += segment.type === 'L' ? 'L' + list(points[i]!) : segment.text;
      break;
    }
    if (!straight[i - 1]) {
      result += (segment as Extract<Segment, { type: 'raw' }>).text;
      continue;
    }
    const turn = last ? undefined : corner(i);
    result += turn ? 'L' + list(turn.enter) + 'Q' + list([...turn.at, ...turn.leave]) : 'L' + list(points[i]!);
  }
  return result + (closed ? 'Z' : '');
}

export function roundPath(d: string, radius: number): string {
  const paths = parsePath(d);
  if (!paths?.length) return d;
  return paths.map(path => roundSubpath(path, radius)).join('');
}

function roundShape(tag: string, attrs: Attributes, radius: number): string {
  if (tag === 'path') {
    attrs.set('d', roundPath(attrs.get('d') ?? '', radius));
    return tag;
  }
  if (tag === 'rect') {
    const size = (name: string) => Number.parseFloat(attrs.get(name) ?? '0') || 0;
    const limit = Math.min(size('width'), size('height')) / 2;
    const value = num(Math.min(limit, Math.max(size('rx') || size('ry'), radius)));
    attrs.set('rx', value);
    attrs.set('ry', value);
    return tag;
  }
  if (tag === 'polygon' || tag === 'polyline') {
    const values = readNumbers(attrs.get('points') ?? '', false);
    if (!values || values.length < 4 || values.length % 2) return tag;
    const pairs = values.flatMap((value, i) => (i % 2 ? [] : [num(value) + ' ' + num(values[i + 1]!)]));
    attrs.delete('points');
    attrs.set('d', roundPath('M' + pairs.join('L') + (tag === 'polygon' ? 'Z' : ''), radius));
    return 'path';
  }
  return tag;
}

// 描边按比例改变所有线宽，保留粗细层次。纯填充图形用同色描边加粗。
export function tuneSvg(svg: string, tune: IconTune): string {
  const base = baseTune(svg);
  const stroked = dominantStroke(svg) !== undefined;
  const ratio = tune.stroke / base.stroke;
  const extra = stroked ? 0 : Math.max(0, tune.stroke - TUNE_FILL_STROKE);
  let result = svg;
  if (ratio !== 1 || tune.radius > 0) {
    result = eachShape(svg, (tag, attrs, paint) => {
      if (painted(paint.stroke)) {
        setPaint(attrs, {
          ...(ratio !== 1 ? { 'stroke-width': num(Number.parseFloat(paint['stroke-width'] ?? '1') * ratio) } : {}),
          ...(tune.radius > 0 ? { 'stroke-linejoin': 'round', 'stroke-linecap': 'round' } : {}),
        });
      } else if (extra > 0 && paint.fill !== 'none' && paint.fill !== 'transparent') {
        setPaint(attrs, { stroke: paint.fill ?? 'currentColor', 'stroke-width': num(extra), 'stroke-linejoin': 'round' });
      }
      return tune.radius > 0 ? roundShape(tag, attrs, tune.radius) : tag;
    });
  }
  const matrix = composeTransformMatrix('0 0 24 24', {
    scale: tune.scale, offsetX: 0, offsetY: 0, rotate: tune.rotate, flipH: tune.flip, flipV: false,
  });
  if (isIdentityMatrix(matrix)) return result;
  return result.replace(/(<svg\b[^>]*>)([\s\S]*)(<\/svg>)/i, (_, start: string, body: string, end: string) =>
    start + '<g transform="' + matrixToSvgString(matrix) + '">' + body + '</g>' + end);
}
