import {
  DEFAULT_TRANSFORM,
  composeTransformMatrix,
  isIdentityMatrix,
  matrixToSvgString,
  multiplyMatrices,
  parseViewBox,
  type AiCandidate,
  type IconTransform,
  type Matrix2D,
} from '@rinova/shared';

export interface Snapshot {
  svg: string;
  transform: IconTransform;
}
export function workspace(candidate: AiCandidate, transform = DEFAULT_TRANSFORM) {
  const initial = { svg: candidate.svg, transform: { ...transform } };
  return { candidate, initial, current: initial, undo: [] as Snapshot[], redo: [] as Snapshot[] };
}
export type Workspace = ReturnType<typeof workspace>;
export function same(a: Snapshot, b: Snapshot) {
  return (
    a.svg === b.svg &&
    (Object.keys(a.transform) as (keyof IconTransform)[]).every(
      (k) => a.transform[k] === b.transform[k],
    )
  );
}
export function commit(w: Workspace, next: Snapshot) {
  if (same(w.current, next)) return;
  w.undo.push(w.current);
  if (w.undo.length > 80) w.undo.shift();
  w.redo = [];
  w.current = next;
}
export function travel(w: Workspace, back: boolean) {
  const target = (back ? w.undo : w.redo).pop();
  if (!target) return;
  (back ? w.redo : w.undo).push(w.current);
  w.current = target;
}
export function inverse(t: Matrix2D): Matrix2D {
  const { a, b, c, d, e, f } = t,
    det = a * d - b * c;
  return {
    a: d / det,
    b: -b / det,
    c: -c / det,
    d: a / det,
    e: (c * f - d * e) / det,
    f: (b * e - a * f) / det,
  };
}
export const board = '0 0 24 24';
function wrap(svg: string, matrix: Matrix2D) {
  if (isIdentityMatrix(matrix)) return svg;
  return svg.replace(
    /(<svg\b[^>]*>)([\s\S]*)(<\/svg>)/i,
    (_, start, body, end) =>
      start + '<g transform="' + matrixToSvgString(matrix) + '">' + body + '</g>' + end,
  );
}
// 将用户看到的 24 格坐标直接交给模型。接受后逆变换到工作副本，以便复位只去掉手动变换。
export function acceptPatch(svg: string, transform: IconTransform): Snapshot {
  return { svg: wrap(svg, inverse(composeTransformMatrix(board, transform))), transform };
}
export function render(snapshot: Snapshot) {
  const raw = snapshot.svg;
  const vb = parseViewBox(/\bviewBox="([^"]+)"/.exec(raw)?.[1] ?? board)!;
  const k = 24 / Math.max(vb.width, vb.height);
  const matrix = multiplyMatrices(composeTransformMatrix(board, snapshot.transform), {
    a: k,
    b: 0,
    c: 0,
    d: k,
    e: 12 - (vb.x + vb.width / 2) * k,
    f: 12 - (vb.y + vb.height / 2) * k,
  });
  const svg = raw.replace(
    /<svg\b([^>]*)>/,
    (_, attrs: string) =>
      '<svg' +
      attrs.replace(/\s(?:width|height|viewBox)="[^"]*"/g, '') +
      ' viewBox="' +
      board +
      '">',
  );
  return wrap(svg, matrix);
}
