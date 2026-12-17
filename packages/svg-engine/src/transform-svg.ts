import { DOMParser, XMLSerializer, type Element, type Node } from '@xmldom/xmldom';
import {
  composeTransformMatrix,
  isIdentityMatrix,
  matrixToSvgString,
  parseViewBox,
  type IconTransform,
} from '@rinova/shared';

function parseSvgRoot(svg: string): Element {
  let doc;
  try {
    doc = new DOMParser({ onError: () => undefined }).parseFromString(svg, 'image/svg+xml');
  } catch {
    throw new Error('SVG 解析失败，请检查 XML 格式是否完整');
  }
  const root = doc.documentElement;
  if (!root || root.tagName !== 'svg') {
    throw new Error('根节点必须为 <svg>');
  }
  return root;
}

function resolveRootViewBox(root: Element): string {
  const viewBox = root.getAttribute('viewBox');
  if (viewBox && parseViewBox(viewBox)) {
    return viewBox;
  }
  const width = Number.parseFloat(root.getAttribute('width') ?? '');
  const height = Number.parseFloat(root.getAttribute('height') ?? '');
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return `0 0 ${width} ${height}`;
  }
  throw new Error('SVG 缺少有效的 viewBox');
}

export function applyTransformToSvg(svg: string, transform: IconTransform): string {
  const root = parseSvgRoot(svg);
  const viewBox = resolveRootViewBox(root);
  const matrix = composeTransformMatrix(viewBox, transform);
  if (isIdentityMatrix(matrix)) {
    return svg;
  }
  const doc = root.ownerDocument!;
  const group = doc.createElement('g');
  group.setAttribute('transform', matrixToSvgString(matrix));
  const children: Node[] = [];
  for (let i = 0; i < root.childNodes.length; i += 1) {
    const child = root.childNodes.item(i);
    if (child) {
      children.push(child);
    }
  }
  for (const child of children) {
    root.removeChild(child);
    group.appendChild(child);
  }
  root.appendChild(group);
  if (!root.getAttribute('xmlns')) {
    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  return new XMLSerializer().serializeToString(root);
}
