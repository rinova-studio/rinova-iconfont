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
  parseStyleDeclarations,
  readPaintState,
  SHAPE_TAGS,
  type PaintState,
} from './color.js';
import { SvgEngineError } from './errors.js';

type OutlineFault = 'outline_element' | 'outline_attribute' | 'outline_style' | 'outline_reference'
  | 'outline_dimension' | 'outline_transform' | 'outline_path' | 'outline_stroke' | 'outline_empty';

// strict 校验、路径解析和实际描边发生在不同阶段。上层只能投影允许的字段，不能透传原始异常。
export class SvgOutlineError extends Error {
  constructor(readonly rule: OutlineFault, message: string, readonly element: number,
    readonly tag: string, readonly attribute?: string, readonly actual?: number, readonly pathOffset?: number) {
    super(message);
  }
}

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

function resolvePaintColor(token: string, preserveGradientRef = false): string {
  if (token === 'currentcolor') {
    return 'currentColor';
  }
  if (token.startsWith('url(')) {
    return preserveGradientRef ? token : 'currentColor';
  }
  return token;
}

const INTERNAL_URL_REF_RE = /^url\(\s*['"]?#[A-Za-z_][A-Za-z0-9_.:-]*['"]?\s*\)$/i;
const STRICT_DEF_TAGS = new Set(['defs', 'linearGradient', 'radialGradient', 'stop']);
const STRICT_GRADIENT_TAGS = new Set(['linearGradient', 'radialGradient']);
const STRICT_ALLOWED_STYLE_PROPS = new Set([
  'fill',
  'stroke',
  'fill-rule',
  'fill-opacity',
  'stroke-opacity',
  'opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stop-color',
  'stop-opacity',
  'color',
]);

function isValidStrictStyle(styleValue: string): boolean {
  if (/\\|@import/i.test(styleValue)) {
    return false;
  }
  const declarations = parseStyleDeclarations(styleValue);
  for (const [prop, val] of Object.entries(declarations)) {
    if (!STRICT_ALLOWED_STYLE_PROPS.has(prop)) {
      return false;
    }
    if (/url\s*\(/i.test(val)) {
      if ((prop !== 'fill' && prop !== 'stroke') || !INTERNAL_URL_REF_RE.test(val.trim())) {
        return false;
      }
    }
  }
  return true;
}

function readElementOpacity(element: Element, inheritedOpacity: number): number {
  const style = parseStyleDeclarations(element.getAttribute('style'));
  const raw = style.opacity ?? element.getAttribute('opacity');
  if (raw === null || raw === undefined || raw.trim() === '') {
    return inheritedOpacity;
  }
  const trimmed = raw.trim();
  const parsed = trimmed.endsWith('%')
    ? Number.parseFloat(trimmed.slice(0, -1)) / 100
    : Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed)) {
    return inheritedOpacity;
  }
  return inheritedOpacity * Math.max(0, Math.min(1, parsed));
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
    'fill-opacity',
    'stroke-opacity',
    'opacity',
    'color',
    'style',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-miterlimit',
    'transform',
    'id',
    'href',
    'xlink:href',
    'offset',
    'stop-color',
    'stop-opacity',
    'gradientUnits',
    'gradientTransform',
    'spreadMethod',
    'fx',
    'fy',
    'fr',
  ]);

  const order = new Map<Element, number>();
  function fault(element: Element, rule: OutlineFault, message: string, attribute?: string, actual?: number, pathOffset?: number) {
    return new SvgOutlineError(rule, message, order.get(element)!, element.tagName, attribute, actual, pathOffset);
  }
  const collectIds = (element: Element): void => {
    order.set(element, order.size);
    if (strict) {
      const tag = element.tagName;
      if (
        element !== root &&
        tag !== 'g' &&
        tag !== 'use' &&
        !SHAPE_TAGS.has(tag) &&
        !STRICT_DEF_TAGS.has(tag)
      )
        throw fault(element, 'outline_element', '仅支持安全矢量图元与渐变定义');
      for (let i = 0; i < element.attributes.length; i++) {
        const attr = element.attributes.item(i)!;
        if (!allowed.has(attr.name) || /\\/i.test(attr.value))
          throw fault(element, 'outline_attribute', '图形含不支持的属性', attr.name);
        if (attr.name === 'style') {
          if (!isValidStrictStyle(attr.value)) throw fault(element, 'outline_style', '图形含不支持的样式属性', attr.name);
        } else if (/url\s*\(/i.test(attr.value)) {
          if (
            (attr.name !== 'fill' && attr.name !== 'stroke') ||
            !INTERNAL_URL_REF_RE.test(attr.value.trim())
          ) {
            throw fault(element, 'outline_reference', '图形含不支持的引用属性', attr.name);
          }
        }
        if (
          (attr.name === 'href' || attr.name === 'xlink:href') &&
          !/^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(attr.value.trim())
        ) {
          throw fault(element, 'outline_reference', '图形含不支持的引用属性', attr.name);
        }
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
          ].includes(attr.name)
        ) {
          const isGradientCoord =
            STRICT_GRADIENT_TAGS.has(tag) &&
            ['x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'fx', 'fy', 'fr'].includes(attr.name) &&
            /^-?(?:\d+\.?\d*|\.\d+)%$/.test(attr.value.trim());
          if (!isGradientCoord && !Number.isFinite(Number(attr.value))) {
            throw fault(element, 'outline_dimension', '尺寸无效', attr.name);
          }
        }
      }
      if (!STRICT_DEF_TAGS.has(tag)) {
        const t = parseSvgTransform(element.getAttribute('transform'));
        if (
          Math.abs(t.a * t.c + t.b * t.d) > 1e-6 ||
          Math.abs(Math.hypot(t.a, t.b) - Math.hypot(t.c, t.d)) > 1e-6
        )
          throw fault(element, 'outline_transform', '请先展开非等比变换', 'transform');
      }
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

  const outputPaths: Array<{
    d: string;
    fill: string;
    fillRule?: 'evenodd';
    opacity?: string;
  }> = [];

  const emitShape = (
    element: Element,
    state: PaintState,
    matrix: Matrix2D,
    elementOpacity: number,
  ): void => {
    if (elementOpacity <= 0) {
      return;
    }
    const d = shapeToPathData(element);
    if (!d) {
      return;
    }
    const parsed = so.pathFromSVG(d);
    if (parsed.error) {
      const position = /at position (\d+)/.exec(parsed.error.message);
      throw fault(element, 'outline_path', '无法解析路径数据', element.tagName === 'path' ? 'd' : undefined,
        undefined, position ? Number(position[1]) : undefined);
    }
    const transformed = transformStrokePath(so, parsed, matrix);
    const fill = normalizeColorToken(state.fill);
    const rawFillOpacity = Number.parseFloat(state.fillOpacity);
    const effectiveFillOpacity =
      (Number.isNaN(rawFillOpacity) ? 1 : Math.max(0, Math.min(1, rawFillOpacity))) *
      elementOpacity;
    if (isPaintedValue(fill) && effectiveFillOpacity > 0) {
      outputPaths.push({
        d: transformed.toSVG(PRECISION),
        fill: resolvePaintColor(fill, strict),
        ...(state.fillRule.trim().toLowerCase() === 'evenodd'
          ? { fillRule: 'evenodd' as const }
          : {}),
        ...(strict && effectiveFillOpacity < 1
          ? { opacity: Number(effectiveFillOpacity.toFixed(3)).toString() }
          : {}),
      });
    }

    const stroke = normalizeColorToken(state.stroke);
    const strokeWidth = Number.parseFloat(state.strokeWidth);
    const rawStrokeOpacity = Number.parseFloat(state.strokeOpacity);
    const effectiveStrokeOpacity =
      (Number.isNaN(rawStrokeOpacity) ? 1 : Math.max(0, Math.min(1, rawStrokeOpacity))) *
      elementOpacity;
    const scale = matrixScaleFactor(matrix);
    if (
      isPaintedValue(stroke) &&
      (Number.isNaN(strokeWidth) || strokeWidth > 0) &&
      effectiveStrokeOpacity > 0 &&
      scale > 0
    ) {
      const width = (Number.isNaN(strokeWidth) ? 1 : strokeWidth) * scale;
      const linecapRaw = state.strokeLinecap.trim().toLowerCase();
      const linejoinRaw = state.strokeLinejoin.trim().toLowerCase();
      const miterLimit = Number.parseFloat(state.strokeMiterlimit);
      let outline: StrokePath;
      try {
        outline = so.buildOutline(transformed, {
          lineWidth: width,
          lineCap: linecapRaw === 'round' || linecapRaw === 'square' ? linecapRaw : 'butt',
          lineJoin: linejoinRaw === 'round' || linejoinRaw === 'bevel' ? linejoinRaw : 'miter',
          miterLimit: Number.isNaN(miterLimit) ? 4 : Math.max(1, miterLimit),
        });
      } catch {
        throw fault(element, 'outline_stroke', '描边转轮廓失败', 'stroke-width', width);
      }
      if (outline.error) throw fault(element, 'outline_stroke', '描边转轮廓失败', 'stroke-width', width);
      const outlineD = outline.toSVG(PRECISION);
      if (outlineD.trim()) {
        outputPaths.push({
          d: outlineD,
          fill: resolvePaintColor(stroke, strict),
          ...(strict && effectiveStrokeOpacity < 1
            ? { opacity: Number(effectiveStrokeOpacity.toFixed(3)).toString() }
            : {}),
        });
      }
    }
  };

  const walk = (
    element: Element,
    inherited: PaintState,
    parentMatrix: Matrix2D,
    inheritedOpacity: number,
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
    const elementOpacity = readElementOpacity(element, inheritedOpacity);
    const localMatrix = parseSvgTransform(element.getAttribute('transform'));
    const matrix = multiplyMatrices(parentMatrix, localMatrix);

    if (SHAPE_TAGS.has(tag)) {
      emitShape(element, state, matrix, elementOpacity);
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
      walk(target, state, usedMatrix, elementOpacity, depth + 1);
      return;
    }
    for (let i = 0; i < element.childNodes.length; i += 1) {
      const child = element.childNodes.item(i);
      if (child && child.nodeType === 1) {
        walk(child as Element, state, matrix, elementOpacity, depth);
      }
    }
  };

  const rootState = readPaintState(root, DEFAULT_PAINT_STATE);
  const rootOpacity = readElementOpacity(root, 1);
  const rootMatrix = parseSvgTransform(root.getAttribute('transform'));
  for (let i = 0; i < root.childNodes.length; i += 1) {
    const child = root.childNodes.item(i);
    if (child && child.nodeType === 1) {
      walk(child as Element, rootState, rootMatrix, rootOpacity, 0);
    }
  }

  if (outputPaths.length === 0) {
    throw fault(root, 'outline_empty', 'SVG 不包含可轮廓化的可视图形', undefined, 0);
  }

  const body = outputPaths
    .map(
      (path) =>
        `<path d="${escapeAttribute(path.d)}" fill="${escapeAttribute(path.fill)}"${
          path.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : ''
        }${path.opacity ? ` fill-opacity="${escapeAttribute(path.opacity)}"` : ''}/>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escapeAttribute(viewBox)}">${body}</svg>`;
}
