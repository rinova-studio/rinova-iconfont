import { createHash } from 'node:crypto';
import { DOMParser, type Element } from '@xmldom/xmldom';
import { normalizeColorToken, parseStyleDeclarations } from './color.js';
import { SvgEngineError } from './errors.js';

const COLOR_ATTRIBUTES = new Set([
  'fill',
  'stroke',
  'stop-color',
  'color',
  'flood-color',
  'lighting-color',
]);

const NUMBER_ATTRIBUTES = new Set([
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'stroke-width',
  'stroke-miterlimit',
  'stroke-dashoffset',
  'stroke-dasharray',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'stop-opacity',
  'offset',
  'points',
  'viewBox',
  'dx',
  'dy',
]);

const NUMBER_TOKEN_PATTERN = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const PATH_TOKEN_PATTERN = /[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const DROPPED_ELEMENTS = new Set(['title', 'desc', 'metadata']);

function canonicalNumber(token: string): string {
  const value = Number(token);
  if (!Number.isFinite(value)) {
    return token;
  }
  if (Object.is(value, -0) || value === 0) {
    return '0';
  }
  return String(value);
}

function normalizeNumberList(value: string): string {
  return value
    .replace(NUMBER_TOKEN_PATTERN, (token) => canonicalNumber(token))
    .replace(/\s*,\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePathData(value: string): string {
  const tokens = value.match(PATH_TOKEN_PATTERN);
  if (!tokens) {
    return value.trim().replace(/\s+/g, ' ');
  }
  return tokens
    .map((token) => (/^[a-zA-Z]$/.test(token) ? token : canonicalNumber(token)))
    .join(' ');
}

function normalizeStyle(value: string): string {
  const declarations = parseStyleDeclarations(value);
  return Object.keys(declarations)
    .sort()
    .map((property) => {
      const raw = declarations[property]!;
      let normalized = raw.trim().replace(/\s+/g, ' ');
      if (COLOR_ATTRIBUTES.has(property)) {
        normalized = normalizeColorToken(normalized);
      } else if (property === 'stroke-width' || property === 'stroke-miterlimit' || property.endsWith('opacity')) {
        normalized = normalizeNumberList(normalized);
      }
      return `${property}:${normalized}`;
    })
    .join(';');
}

function normalizeAttributeValue(name: string, value: string): string {
  const lower = name.toLowerCase();
  if (COLOR_ATTRIBUTES.has(lower)) {
    return normalizeColorToken(value);
  }
  if (lower === 'style') {
    return normalizeStyle(value);
  }
  if (lower === 'd') {
    return normalizePathData(value);
  }
  if (NUMBER_ATTRIBUTES.has(name) || NUMBER_ATTRIBUTES.has(lower)) {
    return normalizeNumberList(value);
  }
  if (lower === 'transform') {
    return value
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\s*,\s*/g, ',')
      .replace(/\(\s+/g, '(')
      .replace(/\s+\)/g, ')');
  }
  return value.trim().replace(/\s+/g, ' ');
}

function shouldSkipAttribute(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower === 'xmlns' || lower.startsWith('xmlns:')) {
    return true;
  }
  if (lower.startsWith('data-')) {
    return true;
  }
  return lower === 'class';
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function collectAttributes(element: Element): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  const attributes = element.attributes;
  if (!attributes) {
    return pairs;
  }
  for (let i = 0; i < attributes.length; i += 1) {
    const attribute = attributes.item(i);
    if (!attribute) {
      continue;
    }
    if (shouldSkipAttribute(attribute.name)) {
      continue;
    }
    pairs.push([attribute.name, normalizeAttributeValue(attribute.name, attribute.value ?? '')]);
  }
  pairs.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
  return pairs;
}

function serializeCanonical(element: Element): string {
  const tag = element.tagName;
  const attrs = collectAttributes(element)
    .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
    .join('');
  const children: string[] = [];
  for (let i = 0; i < element.childNodes.length; i += 1) {
    const child = element.childNodes.item(i);
    if (child && child.nodeType === 1) {
      const childElement = child as Element;
      if (!DROPPED_ELEMENTS.has(childElement.tagName)) {
        children.push(serializeCanonical(childElement));
      }
    }
  }
  if (children.length === 0) {
    return `<${tag}${attrs}/>`;
  }
  return `<${tag}${attrs}>${children.join('')}</${tag}>`;
}

export function canonicalizeSvg(svg: string): string {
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
  return serializeCanonical(root);
}

export function computeGraphicHash(sanitizedSvg: string): string {
  return createHash('sha256').update(canonicalizeSvg(sanitizedSvg), 'utf8').digest('hex');
}
