import { DOMParser, XMLSerializer, type Document, type Element } from '@xmldom/xmldom';
import { SvgEngineError } from './errors.js';

export interface SvgColorAnalysis {
  isMulticolor: boolean;
  hasGradient: boolean;
  colors: string[];
}

export interface PaintState {
  fill: string;
  stroke: string;
  strokeWidth: string;
  strokeLinecap: string;
  strokeLinejoin: string;
  strokeMiterlimit: string;
  fillRule: string;
  fillOpacity: string;
  strokeOpacity: string;
}

export const DEFAULT_PAINT_STATE: PaintState = {
  fill: '#000000',
  stroke: 'none',
  strokeWidth: '1',
  strokeLinecap: 'butt',
  strokeLinejoin: 'miter',
  strokeMiterlimit: '4',
  fillRule: 'nonzero',
  fillOpacity: '1',
  strokeOpacity: '1',
};

export const SHAPE_TAGS = new Set([
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
]);

const GRADIENT_TAGS = new Set(['linearGradient', 'radialGradient', 'stop']);
const HIDDEN_DEFINITION_TAGS = new Set(['clipPath', 'mask', 'filter']);

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  orange: '#ffa500',
  purple: '#800080',
  pink: '#ffc0cb',
  gray: '#808080',
  grey: '#808080',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  silver: '#c0c0c0',
  maroon: '#800000',
  olive: '#808000',
  lime: '#00ff00',
  teal: '#008080',
  navy: '#000080',
  brown: '#a52a2a',
};

function channelToHex(component: string): string | null {
  const trimmed = component.trim();
  if (trimmed.endsWith('%')) {
    const percent = Number.parseFloat(trimmed.slice(0, -1));
    if (!Number.isFinite(percent)) {
      return null;
    }
    return Math.max(0, Math.min(255, Math.round((percent / 100) * 255)))
      .toString(16)
      .padStart(2, '0');
  }
  const value = Number.parseFloat(trimmed);
  if (!Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
}

function alphaToHex(alpha: string): string | null {
  const trimmed = alpha.trim();
  const value = trimmed.endsWith('%')
    ? Number.parseFloat(trimmed.slice(0, -1)) / 100
    : Number.parseFloat(trimmed);
  if (!Number.isFinite(value)) {
    return null;
  }
  const clamped = Math.max(0, Math.min(1, value));
  return Math.round(clamped * 255).toString(16).padStart(2, '0');
}

export function normalizeColorToken(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return '';
  }
  if (trimmed === 'none' || trimmed === 'transparent' || trimmed === 'currentcolor') {
    return trimmed;
  }
  if (trimmed.startsWith('url(')) {
    return trimmed.replace(/\s+/g, ' ');
  }
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return `#${trimmed
      .slice(1)
      .split('')
      .map((char) => `${char}${char}`)
      .join('')}`;
  }
  if (/^#[0-9a-f]{4}$/.test(trimmed)) {
    return `#${trimmed
      .slice(1)
      .split('')
      .map((char) => `${char}${char}`)
      .join('')}`;
  }
  if (/^#[0-9a-f]{6}$/.test(trimmed) || /^#[0-9a-f]{8}$/.test(trimmed)) {
    return trimmed;
  }
  const rgbMatch = /^rgba?\(\s*([^)]+)\)$/.exec(trimmed);
  if (rgbMatch) {
    const parts = rgbMatch[1]!
      .trim()
      .split(/[\s,/]+/)
      .filter(Boolean);
    if (parts.length >= 3) {
      const red = channelToHex(parts[0]!);
      const green = channelToHex(parts[1]!);
      const blue = channelToHex(parts[2]!);
      if (red && green && blue) {
        if (parts.length >= 4) {
          const alpha = alphaToHex(parts[3]!);
          if (alpha) {
            return `#${red}${green}${blue}${alpha}`;
          }
        }
        return `#${red}${green}${blue}`;
      }
    }
  }
  const named = NAMED_COLORS[trimmed];
  if (named) {
    return named;
  }
  return trimmed.replace(/\s+/g, ' ');
}

export function parseStyleDeclarations(style: string | null | undefined): Record<string, string> {
  const declarations: Record<string, string> = {};
  if (!style) {
    return declarations;
  }
  for (const part of style.split(';')) {
    const separator = part.indexOf(':');
    if (separator === -1) {
      continue;
    }
    const property = part.slice(0, separator).trim().toLowerCase();
    const value = part.slice(separator + 1).trim();
    if (property && value) {
      declarations[property] = value;
    }
  }
  return declarations;
}

export function readPaintState(element: Element, inherited: PaintState): PaintState {
  const style = parseStyleDeclarations(element.getAttribute('style'));
  const pick = (name: string, fallback: string): string => {
    if (name in style) {
      return style[name]!;
    }
    const attribute = element.getAttribute(name);
    if (attribute !== null && attribute !== '') {
      return attribute;
    }
    return fallback;
  };
  return {
    fill: pick('fill', inherited.fill),
    stroke: pick('stroke', inherited.stroke),
    strokeWidth: pick('stroke-width', inherited.strokeWidth),
    strokeLinecap: pick('stroke-linecap', inherited.strokeLinecap),
    strokeLinejoin: pick('stroke-linejoin', inherited.strokeLinejoin),
    strokeMiterlimit: pick('stroke-miterlimit', inherited.strokeMiterlimit),
    fillRule: pick('fill-rule', inherited.fillRule),
    fillOpacity: pick('fill-opacity', inherited.fillOpacity),
    strokeOpacity: pick('stroke-opacity', inherited.strokeOpacity),
  };
}

export function isPaintedValue(token: string): boolean {
  return token !== '' && token !== 'none' && token !== 'transparent';
}

export function isVisiblePaint(token: string): boolean {
  return isPaintedValue(token) && token !== 'currentcolor';
}

function parseSvgDocument(svg: string): Document {
  if (typeof svg !== 'string' || svg.trim() === '') {
    throw new SvgEngineError('SVG_PARSE_ERROR', 'SVG 内容为空');
  }
  let doc: Document;
  try {
    doc = new DOMParser({ onError: () => undefined }).parseFromString(svg, 'image/svg+xml');
  } catch {
    throw new SvgEngineError('SVG_PARSE_ERROR', 'SVG 解析失败，请检查 XML 格式是否完整');
  }
  const root = doc.documentElement;
  if (!root || root.tagName !== 'svg') {
    throw new SvgEngineError('SVG_PARSE_ERROR', '根节点必须为 <svg>');
  }
  return doc;
}

function getHref(element: Element): string | null {
  return element.getAttribute('href') ?? element.getAttribute('xlink:href');
}

function collectIds(root: Element): Map<string, Element> {
  const map = new Map<string, Element>();
  const visit = (element: Element): void => {
    const id = element.getAttribute('id');
    if (id) {
      map.set(id, element);
    }
    for (let i = 0; i < element.childNodes.length; i += 1) {
      const child = element.childNodes.item(i);
      if (child && child.nodeType === 1) {
        visit(child as Element);
      }
    }
  };
  visit(root);
  return map;
}

function hasAnyGradient(root: Element): boolean {
  let found = false;
  const visit = (element: Element): void => {
    if (found) {
      return;
    }
    if (element.tagName === 'linearGradient' || element.tagName === 'radialGradient') {
      found = true;
      return;
    }
    for (let i = 0; i < element.childNodes.length; i += 1) {
      const child = element.childNodes.item(i);
      if (child && child.nodeType === 1) {
        visit(child as Element);
      }
    }
  };
  visit(root);
  return found;
}

export function analyzeSvgColors(svg: string): SvgColorAnalysis {
  const doc = parseSvgDocument(svg);
  const root = doc.documentElement!;
  const ids = collectIds(root);
  const hasGradient = hasAnyGradient(root);
  const colors = new Set<string>();

  const inspectState = (state: PaintState): void => {
    const fill = normalizeColorToken(state.fill);
    const fillOpacity = Number.parseFloat(state.fillOpacity);
    if (isVisiblePaint(fill)) {
      if (fill.startsWith('url(')) {
        colors.add('__gradient__');
      } else if (!Number.isFinite(fillOpacity) || fillOpacity > 0) {
        colors.add(fill);
      }
    }
    const stroke = normalizeColorToken(state.stroke);
    const strokeWidth = Number.parseFloat(state.strokeWidth);
    const strokeOpacity = Number.parseFloat(state.strokeOpacity);
    if (
      isVisiblePaint(stroke) &&
      (Number.isNaN(strokeWidth) || strokeWidth > 0) &&
      (Number.isNaN(strokeOpacity) || strokeOpacity > 0)
    ) {
      if (stroke.startsWith('url(')) {
        colors.add('__gradient__');
      } else {
        colors.add(stroke);
      }
    }
  };

  const walk = (element: Element, inherited: PaintState, depth: number): void => {
    const tag = element.tagName;
    if (GRADIENT_TAGS.has(tag) || HIDDEN_DEFINITION_TAGS.has(tag) || tag === 'defs') {
      return;
    }
    const state = readPaintState(element, inherited);
    if (SHAPE_TAGS.has(tag)) {
      inspectState(state);
      return;
    }
    if (tag === 'use') {
      if (depth >= 8) {
        return;
      }
      const href = getHref(element);
      if (href && href.startsWith('#')) {
        const target = ids.get(href.slice(1));
        if (target && target !== element) {
          walk(target, state, depth + 1);
        }
      }
      return;
    }
    for (let i = 0; i < element.childNodes.length; i += 1) {
      const child = element.childNodes.item(i);
      if (child && child.nodeType === 1) {
        walk(child as Element, state, depth);
      }
    }
  };

  walk(root, DEFAULT_PAINT_STATE, 0);

  const hasGradientPaint = colors.delete('__gradient__');
  const colorList = Array.from(colors).sort();
  return {
    isMulticolor: hasGradient || hasGradientPaint || colorList.length > 1,
    hasGradient: hasGradient || hasGradientPaint,
    colors: colorList,
  };
}

export function detectMulticolor(svg: string): boolean {
  return analyzeSvgColors(svg).isMulticolor;
}

const COLOR_STYLE_PROPERTIES = [
  'fill',
  'stroke',
  'fill-rule',
  'fill-opacity',
  'stroke-opacity',
  'filter',
];

function stripStyleProperties(element: Element, properties: string[]): void {
  const style = element.getAttribute('style');
  if (!style) {
    return;
  }
  const declarations = parseStyleDeclarations(style);
  for (const property of properties) {
    delete declarations[property];
  }
  const remaining = Object.entries(declarations)
    .map(([property, value]) => `${property}:${value}`)
    .join(';');
  if (remaining) {
    element.setAttribute('style', remaining);
  } else {
    element.removeAttribute('style');
  }
}

function removeGradientElements(element: Element): void {
  const children: Element[] = [];
  for (let i = 0; i < element.childNodes.length; i += 1) {
    const child = element.childNodes.item(i);
    if (child && child.nodeType === 1) {
      children.push(child as Element);
    }
  }
  for (const child of children) {
    if (GRADIENT_TAGS.has(child.tagName) || child.tagName === 'filter') {
      element.removeChild(child);
    } else {
      removeGradientElements(child);
    }
  }
  if (element.tagName === 'defs') {
    const hasElementChild = Array.from({ length: element.childNodes.length }, (_, index) =>
      element.childNodes.item(index),
    ).some((node) => node !== null && node.nodeType === 1);
    if (!hasElementChild) {
      const parent = element.parentNode;
      if (parent) {
        parent.removeChild(element);
      }
    }
  }
}

function materializeMonochromePaint(element: Element, state: PaintState): void {
  const fill = normalizeColorToken(state.fill);
  const stroke = normalizeColorToken(state.stroke);
  const fillOpacity = Number.parseFloat(state.fillOpacity);
  const strokeOpacity = Number.parseFloat(state.strokeOpacity);
  const strokeWidth = Number.parseFloat(state.strokeWidth);

  stripStyleProperties(element, COLOR_STYLE_PROPERTIES);
  element.removeAttribute('fill-rule');
  element.removeAttribute('color');
  element.removeAttribute('filter');

  const fillVisible =
    isPaintedValue(fill) && (Number.isNaN(fillOpacity) || fillOpacity > 0);
  if (fillVisible) {
    element.setAttribute('fill', 'currentColor');
    if (state.fillRule.trim().toLowerCase() === 'evenodd') {
      element.setAttribute('fill-rule', 'evenodd');
    }
  } else {
    element.setAttribute('fill', 'none');
  }

  const strokeVisible =
    isPaintedValue(stroke) &&
    (Number.isNaN(strokeWidth) || strokeWidth > 0) &&
    (Number.isNaN(strokeOpacity) || strokeOpacity > 0);
  if (strokeVisible) {
    element.setAttribute('stroke', 'currentColor');
  } else {
    element.removeAttribute('stroke');
  }
  element.removeAttribute('stroke-opacity');
  element.removeAttribute('fill-opacity');
}

function stripContainerPaint(element: Element): void {
  stripStyleProperties(element, COLOR_STYLE_PROPERTIES);
  element.removeAttribute('fill');
  element.removeAttribute('stroke');
  element.removeAttribute('fill-rule');
  element.removeAttribute('fill-opacity');
  element.removeAttribute('stroke-opacity');
  element.removeAttribute('color');
  element.removeAttribute('filter');
}

export function convertToMonochrome(svg: string): string {
  const doc = parseSvgDocument(svg);
  const root = doc.documentElement!;
  removeGradientElements(root);

  const walk = (element: Element, inherited: PaintState, isRoot: boolean): void => {
    const tag = element.tagName;
    if (GRADIENT_TAGS.has(tag)) {
      return;
    }
    const state = readPaintState(element, inherited);
    if (SHAPE_TAGS.has(tag) || tag === 'use') {
      materializeMonochromePaint(element, state);
      return;
    }
    if (tag === 'defs' || HIDDEN_DEFINITION_TAGS.has(tag)) {
      for (let i = 0; i < element.childNodes.length; i += 1) {
        const child = element.childNodes.item(i);
        if (child && child.nodeType === 1) {
          walk(child as Element, state, false);
        }
      }
      return;
    }
    for (let i = element.childNodes.length - 1; i >= 0; i -= 1) {
      const child = element.childNodes.item(i);
      if (child && child.nodeType === 1) {
        walk(child as Element, state, false);
      }
    }
    if (isRoot) {
      stripContainerPaint(element);
      if (!element.getAttribute('xmlns')) {
        element.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }
    } else if (tag === 'g' || tag === 'svg') {
      stripContainerPaint(element);
    }
  };

  walk(root, DEFAULT_PAINT_STATE, true);
  const output = new XMLSerializer().serializeToString(root);
  return output;
}
