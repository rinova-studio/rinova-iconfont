import { DOMParser, type Element } from '@xmldom/xmldom';
import {
  isIdentityMatrix,
  matrixScaleFactor,
  multiplyMatrices,
  parseSvgTransform,
  type Matrix2D,
} from '@rinova/shared';
import { init, type Path as StrokePath, type StrokeOutline } from 'stroke-outline';
import {
  DEFAULT_PAINT_STATE,
  isPaintedValue,
  normalizeColorToken,
  readPaintState,
  SHAPE_TAGS,
  type PaintState,
} from './color.js';
import { SvgEngineError } from './errors.js';

const PRECISION = 3;

let strokeOutlinePromise: Promise<StrokeOutline> | null = null;

export function initStrokeOutline(): Promise<StrokeOutline> {
  if (!strokeOutlinePromise) {
    strokeOutlinePromise = init();
  }
  return strokeOutlinePromise;
}

function numberAttr(element: Element, name: string, fallback = 0): number {
  const raw = element.getAttribute(name);
  if (raw === null || raw === '') {
    return fallback;
  }
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parsePointPairs(value: string | null): Array<[number, number]> {
  if (!value) {
    return [];
  }
  const numbers = value.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    pairs.push([numbers[i]!, numbers[i + 1]!]);
  }
  return pairs;
}

function shapeToPathData(element: Element): string {
  const tag = element.tagName;
  if (tag === 'path') {
    return (element.getAttribute('d') ?? '').trim();
  }
  if (tag === 'line') {
    const x1 = numberAttr(element, 'x1');
    const y1 = numberAttr(element, 'y1');
    const x2 = numberAttr(element, 'x2');
    const y2 = numberAttr(element, 'y2');
    return `M${x1} ${y1} L${x2} ${y2}`;
  }
  if (tag === 'polyline' || tag === 'polygon') {
    const points = parsePointPairs(element.getAttribute('points'));
    if (points.length === 0) {
      return '';
    }
    const body = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
    return `${body}${tag === 'polygon' ? ' Z' : ''}`;
  }
  if (tag === 'circle') {
    const cx = numberAttr(element, 'cx');
    const cy = numberAttr(element, 'cy');
    const r = numberAttr(element, 'r');
    if (r <= 0) {
      return '';
    }
    return `M${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} Z`;
  }
  if (tag === 'ellipse') {
    const cx = numberAttr(element, 'cx');
    const cy = numberAttr(element, 'cy');
    const rx = numberAttr(element, 'rx');
    const ry = numberAttr(element, 'ry');
    if (rx <= 0 || ry <= 0) {
      return '';
    }
    return `M${cx + rx} ${cy} A${rx} ${ry} 0 1 0 ${cx - rx} ${cy} A${rx} ${ry} 0 1 0 ${cx + rx} ${cy} Z`;
  }
  if (tag === 'rect') {
    const x = numberAttr(element, 'x');
    const y = numberAttr(element, 'y');
    const width = numberAttr(element, 'width');
    const height = numberAttr(element, 'height');
    if (width <= 0 || height <= 0) {
      return '';
    }
    const hasRx = element.getAttribute('rx') !== null;
    const hasRy = element.getAttribute('ry') !== null;
    let rx = hasRx ? numberAttr(element, 'rx') : hasRy ? numberAttr(element, 'ry') : 0;
    let ry = hasRy ? numberAttr(element, 'ry') : rx;
    rx = Math.min(Math.max(rx, 0), width / 2);
    ry = Math.min(Math.max(ry, 0), height / 2);
    if (rx === 0 || ry === 0) {
      return `M${x} ${y} H${x + width} V${y + height} H${x} Z`;
    }
    return [
      `M${x + rx} ${y}`,
      `H${x + width - rx}`,
      `A${rx} ${ry} 0 0 1 ${x + width} ${y + ry}`,
      `V${y + height - ry}`,
      `A${rx} ${ry} 0 0 1 ${x + width - rx} ${y + height}`,
      `H${x + rx}`,
      `A${rx} ${ry} 0 0 1 ${x} ${y + height - ry}`,
      `V${y + ry}`,
      `A${rx} ${ry} 0 0 1 ${x + rx} ${y}`,
      'Z',
    ].join(' ');
  }
  return '';
}

function parsePath(so: StrokeOutline, d: string): StrokePath {
  const path = so.pathFromSVG(d);
  if (path.error) {
    throw new Error(`无法解析路径数据: ${path.error.message}`);
  }
  return path;
}

function transformStrokePath(so: StrokeOutline, path: StrokePath, matrix: Matrix2D): StrokePath {
  if (isIdentityMatrix(matrix)) {
    return path;
  }
  const output = new so.Path();
  const tx = (x: number, y: number) => ({
    x: matrix.a * x + matrix.c * y + matrix.e,
    y: matrix.b * x + matrix.d * y + matrix.f,
  });
  for (const command of path.commands) {
    switch (command.type) {
      case 'moveTo': {
        const point = tx(command.x, command.y);
        output.moveTo(point.x, point.y);
        break;
      }
      case 'lineTo': {
        const point = tx(command.x, command.y);
        output.lineTo(point.x, point.y);
        break;
      }
      case 'quadTo': {
        const control = tx(command.cx, command.cy);
        const end = tx(command.x, command.y);
        output.quadTo(control.x, control.y, end.x, end.y);
        break;
      }
      case 'cubicTo': {
        const control1 = tx(command.c1x, command.c1y);
        const control2 = tx(command.c2x, command.c2y);
        const end = tx(command.x, command.y);
        output.cubicTo(control1.x, control1.y, control2.x, control2.y, end.x, end.y);
        break;
      }
      case 'close':
        output.close();
        break;
    }
  }
  return output;
}

function resolveViewBox(root: Element): string {
  const viewBox = root.getAttribute('viewBox');
  if (viewBox && viewBox.trim()) {
    return viewBox
      .trim()
      .split(/[\s,]+/)
      .join(' ');
  }
  const width = numberAttr(root, 'width');
  const height = numberAttr(root, 'height');
  if (width > 0 && height > 0) {
    return `0 0 ${width} ${height}`;
  }
  throw new SvgEngineError('EMPTY_SVG_CANVAS', 'SVG 缺少有效的 viewBox 或宽高');
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function resolvePaintColor(token: string): string {
  if (token === 'currentcolor' || token.startsWith('url(')) {
    return 'currentColor';
  }
  return token;
}

function translateMatrix(tx: number, ty: number): Matrix2D {
  return { a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
}

export async function outlineStrokes(svg: string): Promise<string> {
  return outlineWithEngine(svg, await initStrokeOutline());
}

export function outlineWithEngine(svg: string, so: StrokeOutline, strict = false): string {
  if (typeof svg !== 'string' || svg.trim() === '') {
    throw new SvgEngineError('SVG_PARSE_ERROR', 'SVG 内容为空');
  }
  let doc;
  try {
    doc = new DOMParser({ onError: () => undefined }).parseFromString(svg, 'image/svg+xml');
  } catch {
    throw new SvgEngineError('SVG_PARSE_ERROR', 'SVG 解析失败，请检查 XML 格式是否完整');
  }
  const root = doc.documentElement;
  if (!root || root.tagName !== 'svg') {
    throw new SvgEngineError('SVG_PARSE_ERROR', '根节点必须为 <svg>');
  }
  const viewBox = resolveViewBox(root);

  const ids = new Map<string, Element>();
  const allowed = new Set([
    'xmlns',
    'xmlns:xlink',
    'viewBox',
    'width',
    'height',
    'x',
    'y',
    'rx',
    'ry',
    'cx',
    'cy',
    'r',
    'x1',
    'x2',
    'y1',
    'y2',
    'points',
    'd',
    'fill',
    'stroke',
    'fill-rule',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-miterlimit',
    'transform',
    'id',
  ]);

  const collectIds = (element: Element): void => {
    if (strict) {
      if (element !== root && element.tagName !== 'g' && !SHAPE_TAGS.has(element.tagName))
        throw new Error('仅支持简单单色图形');
      for (let i = 0; i < element.attributes.length; i++) {
        const attr = element.attributes.item(i)!;
        if (!allowed.has(attr.name) || /url\s*\(|\\/i.test(attr.value))
          throw new Error('图形含不支持的属性');
        if (
          [
            'width',
            'height',
            'x',
            'y',
            'rx',
            'ry',
            'cx',
            'cy',
            'r',
            'x1',
            'x2',
            'y1',
            'y2',
            'stroke-width',
          ].includes(attr.name) &&
          !Number.isFinite(Number(attr.value))
        )
          throw new Error('尺寸无效');
      }
      const t = parseSvgTransform(element.getAttribute('transform'));
      if (
        Math.abs(t.a * t.c + t.b * t.d) > 1e-6 ||
        Math.abs(Math.hypot(t.a, t.b) - Math.hypot(t.c, t.d)) > 1e-6
      )
        throw new Error('请先展开非等比变换');
    }
    const id = element.getAttribute('id');
    if (id) {
      ids.set(id, element);
    }
    for (let i = 0; i < element.childNodes.length; i += 1) {
      const child = element.childNodes.item(i);
      if (child && child.nodeType === 1) {
        collectIds(child as Element);
      }
    }
  };
  collectIds(root);

  const outputPaths: Array<{ d: string; fill: string; fillRule?: 'evenodd' }> = [];

  const emitShape = (element: Element, state: PaintState, matrix: Matrix2D): void => {
    const d = shapeToPathData(element);
    if (!d) {
      return;
    }
    const parsed = parsePath(so, d);
    const transformed = transformStrokePath(so, parsed, matrix);
    const fill = normalizeColorToken(state.fill);
    const fillOpacity = Number.parseFloat(state.fillOpacity);
    if (isPaintedValue(fill) && (Number.isNaN(fillOpacity) || fillOpacity > 0)) {
      outputPaths.push({
        d: transformed.toSVG(PRECISION),
        fill: resolvePaintColor(fill),
        ...(state.fillRule.trim().toLowerCase() === 'evenodd'
          ? { fillRule: 'evenodd' as const }
          : {}),
      });
    }

    const stroke = normalizeColorToken(state.stroke);
    const strokeWidth = Number.parseFloat(state.strokeWidth);
    const strokeOpacity = Number.parseFloat(state.strokeOpacity);
    const scale = matrixScaleFactor(matrix);
    if (
      isPaintedValue(stroke) &&
      (Number.isNaN(strokeWidth) || strokeWidth > 0) &&
      (Number.isNaN(strokeOpacity) || strokeOpacity > 0) &&
      scale > 0
    ) {
      const width = (Number.isNaN(strokeWidth) ? 1 : strokeWidth) * scale;
      const linecapRaw = state.strokeLinecap.trim().toLowerCase();
      const linejoinRaw = state.strokeLinejoin.trim().toLowerCase();
      const miterLimit = Number.parseFloat(state.strokeMiterlimit);
      const outline = so.buildOutline(transformed, {
        lineWidth: width,
        lineCap: linecapRaw === 'round' || linecapRaw === 'square' ? linecapRaw : 'butt',
        lineJoin: linejoinRaw === 'round' || linejoinRaw === 'bevel' ? linejoinRaw : 'miter',
        miterLimit: Number.isNaN(miterLimit) ? 4 : Math.max(1, miterLimit),
      });
      if (outline.error) {
        throw new Error(`描边转轮廓失败: ${outline.error.message}`);
      }
      const outlineD = outline.toSVG(PRECISION);
      if (outlineD.trim()) {
        outputPaths.push({ d: outlineD, fill: resolvePaintColor(stroke) });
      }
    }
  };

  const walk = (
    element: Element,
    inherited: PaintState,
    parentMatrix: Matrix2D,
    depth: number,
  ): void => {
    const tag = element.tagName;
    if (
      tag === 'defs' ||
      tag === 'linearGradient' ||
      tag === 'radialGradient' ||
      tag === 'stop' ||
      tag === 'clipPath' ||
      tag === 'mask' ||
      tag === 'title' ||
      tag === 'desc' ||
      tag === 'metadata'
    ) {
      return;
    }
    const state = readPaintState(element, inherited);
    const localMatrix = parseSvgTransform(element.getAttribute('transform'));
    const matrix = multiplyMatrices(parentMatrix, localMatrix);

    if (SHAPE_TAGS.has(tag)) {
      emitShape(element, state, matrix);
      return;
    }
    if (tag === 'use') {
      if (depth >= 8) {
        return;
      }
      const href = element.getAttribute('href') ?? element.getAttribute('xlink:href');
      if (!href || !href.startsWith('#')) {
        return;
      }
      const target = ids.get(href.slice(1));
      if (!target || target === element) {
        return;
      }
      const x = numberAttr(element, 'x');
      const y = numberAttr(element, 'y');
      const usedMatrix = multiplyMatrices(matrix, translateMatrix(x, y));
      walk(target, state, usedMatrix, depth + 1);
      return;
    }
    for (let i = 0; i < element.childNodes.length; i += 1) {
      const child = element.childNodes.item(i);
      if (child && child.nodeType === 1) {
        walk(child as Element, state, matrix, depth);
      }
    }
  };

  const rootState = readPaintState(root, DEFAULT_PAINT_STATE);
  const rootMatrix = parseSvgTransform(root.getAttribute('transform'));
  for (let i = 0; i < root.childNodes.length; i += 1) {
    const child = root.childNodes.item(i);
    if (child && child.nodeType === 1) {
      walk(child as Element, rootState, rootMatrix, 0);
    }
  }

  if (outputPaths.length === 0) {
    throw new Error('SVG 不包含可轮廓化的可视图形');
  }

  const body = outputPaths
    .map(
      (path) =>
        `<path d="${escapeAttribute(path.d)}" fill="${escapeAttribute(path.fill)}"${
          path.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : ''
        }/>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escapeAttribute(viewBox)}">${body}</svg>`;
}
