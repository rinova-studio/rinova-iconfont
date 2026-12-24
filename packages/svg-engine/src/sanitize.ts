import { DOMParser, XMLSerializer, type Document, type Element, type Node } from '@xmldom/xmldom';
import { SvgEngineError } from './errors.js';

export { SvgEngineError } from './errors.js';
export type { SvgErrorCode } from './errors.js';
export { computeGraphicHash } from './fingerprint.js';

export interface SanitizeResult {
  sanitizedSvg: string;
  viewBox: string;
  width: number;
  height: number;
}

const FILTER_ELEMENTS = new Set([
  'filter',
  'feBlend',
  'feColorMatrix',
  'feComponentTransfer',
  'feFuncR',
  'feFuncG',
  'feFuncB',
  'feFuncA',
  'feComposite',
  'feConvolveMatrix',
  'feDiffuseLighting',
  'feDisplacementMap',
  'feDistantLight',
  'feDropShadow',
  'feFlood',
  'feGaussianBlur',
  'feMerge',
  'feMergeNode',
  'feMorphology',
  'feOffset',
  'fePointLight',
  'feSpecularLighting',
  'feSpotLight',
  'feTile',
  'feTurbulence',
]);

const ALLOWED_ELEMENTS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
  'defs',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'use',
  ...FILTER_ELEMENTS,
]);

const INTERNAL_HREF_ELEMENTS = new Set(['use', 'linearGradient', 'radialGradient']);

const DROPPED_ELEMENTS = new Set(['title', 'desc', 'metadata']);

const DRAWING_ELEMENTS = new Set(['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'use']);

const HIDDEN_CONTAINERS = new Set([
  'defs',
  'clipPath',
  'mask',
  'linearGradient',
  'radialGradient',
  ...FILTER_ELEMENTS,
]);

const NUMBER_PATTERN = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

function parseNumbers(value: string | null): number[] {
  if (!value) {
    return [];
  }
  const matches = value.match(NUMBER_PATTERN);
  if (!matches) {
    return [];
  }
  return matches.map(Number).filter((number) => Number.isFinite(number));
}

function parseViewBox(value: string | null): [number, number, number, number] | null {
  if (!value) {
    return null;
  }
  const parts = value.trim().split(/[\s,]+/);
  if (parts.length !== 4) {
    return null;
  }
  const numbers = parts.map(Number);
  if (numbers.some((number) => !Number.isFinite(number))) {
    return null;
  }
  const width = numbers[2]!;
  const height = numbers[3]!;
  if (width <= 0 || height <= 0) {
    return null;
  }
  return [numbers[0]!, numbers[1]!, width, height];
}

function parseLength(value: string | null): number | null {
  if (!value) {
    return null;
  }
  const match = /^\s*(\d+\.?\d*|\.\d+)(?:px)?\s*$/.exec(value);
  if (!match) {
    return null;
  }
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function hasNonEmptyGeometry(element: Element): boolean {
  const tag = element.tagName;
  switch (tag) {
    case 'path': {
      const d = element.getAttribute('d');
      return Boolean(d && d.trim() && parseNumbers(d).length > 0);
    }
    case 'circle': {
      const r = parseNumbers(element.getAttribute('r'));
      return r.length > 0 && r[0]! > 0;
    }
    case 'ellipse': {
      const rx = parseNumbers(element.getAttribute('rx'));
      const ry = parseNumbers(element.getAttribute('ry'));
      return rx.length > 0 && ry.length > 0 && rx[0]! > 0 && ry[0]! > 0;
    }
    case 'rect': {
      const width = parseNumbers(element.getAttribute('width'));
      const height = parseNumbers(element.getAttribute('height'));
      return width.length > 0 && height.length > 0 && width[0]! > 0 && height[0]! > 0;
    }
    case 'line': {
      const x1 = parseNumbers(element.getAttribute('x1'))[0] ?? 0;
      const y1 = parseNumbers(element.getAttribute('y1'))[0] ?? 0;
      const x2 = parseNumbers(element.getAttribute('x2'))[0] ?? 0;
      const y2 = parseNumbers(element.getAttribute('y2'))[0] ?? 0;
      return x1 !== x2 || y1 !== y2;
    }
    case 'polyline': {
      return parseNumbers(element.getAttribute('points')).length >= 4;
    }
    case 'polygon': {
      return parseNumbers(element.getAttribute('points')).length >= 6;
    }
    case 'use': {
      const href = element.getAttribute('href') ?? element.getAttribute('xlink:href');
      return Boolean(href && /^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(href.trim()));
    }
    default:
      return false;
  }
}

function normalizeProtocolCheck(value: string): string {
  return value.replace(/[\u0000-\u0020\\]+/g, '').toLowerCase();
}

function validateElement(element: Element): void {
  const tag = element.tagName;

  if (!ALLOWED_ELEMENTS.has(tag)) {
    throw new SvgEngineError('UNSAFE_SVG_CONTENT', `SVG 包含不允许的元素 <${tag}>`);
  }

  const attributes = element.attributes;
  if (attributes) {
    for (let i = 0; i < attributes.length; i += 1) {
      const attribute = attributes.item(i);
      if (!attribute) {
        continue;
      }
      const name = attribute.name;
      const lowerName = name.toLowerCase();
      const value = attribute.value ?? '';

      if (lowerName.startsWith('on')) {
        throw new SvgEngineError('UNSAFE_SVG_CONTENT', `SVG 包含不允许的事件属性 ${name}`);
      }

      const normalized = normalizeProtocolCheck(value);
      if (normalized.includes('javascript:') || normalized.includes('vbscript:')) {
        throw new SvgEngineError('UNSAFE_SVG_CONTENT', `SVG 包含不安全的协议引用 ${name}`);
      }

      if (/@import/i.test(value) || /url\(\s*['"]?\s*(?:https?:)?\/\//i.test(value)) {
        throw new SvgEngineError('UNSAFE_SVG_CONTENT', 'SVG 包含不允许的外部资源引用');
      }

      if (lowerName === 'href' || lowerName.endsWith(':href')) {
        if (
          !INTERNAL_HREF_ELEMENTS.has(tag) ||
          !/^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(value.trim())
        ) {
          throw new SvgEngineError('UNSAFE_SVG_CONTENT', 'SVG 包含不允许的外部资源引用');
        }
      }

      if (lowerName === 'src') {
        throw new SvgEngineError('UNSAFE_SVG_CONTENT', 'SVG 包含不允许的外部资源引用');
      }
    }
  }
}

function sanitizeChildren(
  parent: Element,
  hidden: boolean,
  counters: { visible: number },
): void {
  const children: Node[] = [];
  for (let i = 0; i < parent.childNodes.length; i += 1) {
    const child = parent.childNodes.item(i);
    if (child) {
      children.push(child);
    }
  }

  for (const child of children) {
    if (child.nodeType === 1) {
      const element = child as Element;
      const tag = element.tagName;
      if (DROPPED_ELEMENTS.has(tag)) {
        parent.removeChild(element);
        continue;
      }
      validateElement(element);
      const childHidden = hidden || HIDDEN_CONTAINERS.has(tag);
      if (!childHidden && DRAWING_ELEMENTS.has(tag) && hasNonEmptyGeometry(element)) {
        counters.visible += 1;
      }
      sanitizeChildren(element, childHidden, counters);
    } else {
      parent.removeChild(child);
    }
  }
}

function ensureXlinkNamespace(input: string): string {
  if (!/\bxlink:/i.test(input) || /\bxmlns:xlink\s*=/i.test(input)) {
    return input;
  }
  return input.replace(/<svg\b/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
}

function parseDocument(input: string): Document {
  try {
    return new DOMParser({
      onError: () => undefined,
    }).parseFromString(ensureXlinkNamespace(input), 'image/svg+xml');
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/only one element/i.test(message)) {
      throw new SvgEngineError('MULTIPLE_SVGS_NOT_ALLOWED', '一次只能导入一枚 SVG，请分次导入');
    }
    throw new SvgEngineError('SVG_PARSE_ERROR', 'SVG 解析失败，请检查 XML 格式是否完整');
  }
}

export function sanitizeSvg(input: string): SanitizeResult {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new SvgEngineError('SVG_PARSE_ERROR', 'SVG 内容为空');
  }
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(input)) {
    throw new SvgEngineError('UNSAFE_SVG_CONTENT', 'SVG 不允许包含 DOCTYPE 或实体声明');
  }
  const trimmedInput = input.trim();
  if (!trimmedInput.startsWith('<') || !trimmedInput.endsWith('>')) {
    if (/<svg[\s>]/i.test(input)) {
      throw new SvgEngineError('MULTIPLE_SVGS_NOT_ALLOWED', '一次只能导入一枚 SVG，请分次导入');
    }
    throw new SvgEngineError('SVG_PARSE_ERROR', 'SVG 解析失败，请检查 XML 格式是否完整');
  }

  const doc = parseDocument(input);

  let significantRoots = 0;
  let hasSvgRoot = false;
  for (let i = 0; i < doc.childNodes.length; i += 1) {
    const node = doc.childNodes.item(i);
    if (!node) {
      continue;
    }
    if (node.nodeType === 1) {
      significantRoots += 1;
      if ((node as Element).tagName === 'svg') {
        hasSvgRoot = true;
      }
    } else if (node.nodeType === 3 && (node.nodeValue ?? '').trim() !== '') {
      significantRoots += 1;
    }
  }

  if (significantRoots > 1 || (significantRoots === 1 && !hasSvgRoot && doc.documentElement?.tagName !== 'svg')) {
    if (hasSvgRoot) {
      throw new SvgEngineError('MULTIPLE_SVGS_NOT_ALLOWED', '一次只能导入一枚 SVG，请分次导入');
    }
    throw new SvgEngineError('SVG_PARSE_ERROR', '根节点必须为 <svg>');
  }

  const root = doc.documentElement;
  if (!root || root.tagName !== 'svg') {
    throw new SvgEngineError('SVG_PARSE_ERROR', '根节点必须为 <svg>');
  }

  validateElement(root);

  const viewBoxValue = root.getAttribute('viewBox');
  let parsedViewBox = parseViewBox(viewBoxValue);
  if (!parsedViewBox) {
    const width = parseLength(root.getAttribute('width'));
    const height = parseLength(root.getAttribute('height'));
    if (width && height) {
      parsedViewBox = [0, 0, width, height];
    }
  }
  if (!parsedViewBox) {
    throw new SvgEngineError('EMPTY_SVG_CANVAS', 'SVG 缺少有效的 viewBox 或宽高，无法确定画布');
  }

  const counters = { visible: 0 };
  sanitizeChildren(root, false, counters);
  if (counters.visible === 0) {
    throw new SvgEngineError('EMPTY_SVG_CANVAS', 'SVG 画布为空，未找到可显示的图形');
  }

  const [x, y, width, height] = parsedViewBox;
  const viewBox = `${x} ${y} ${width} ${height}`;
  root.setAttribute('viewBox', viewBox);
  if (!root.getAttribute('xmlns')) {
    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }

  const sanitizedSvg = new XMLSerializer().serializeToString(root);
  return { sanitizedSvg, viewBox, width, height };
}
