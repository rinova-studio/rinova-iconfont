import { z } from 'zod';

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Matrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface TransformLike {
  scale: number;
  offsetX: number;
  offsetY: number;
  rotate: number;
  flipH: boolean;
  flipV: boolean;
}

export const iconTransformSchema = z.object({
  scale: z.number().min(60, '缩放比例需在 60–140 之间').max(140, '缩放比例需在 60–140 之间'),
  offsetX: z.number().finite('位移必须为有限数值'),
  offsetY: z.number().finite('位移必须为有限数值'),
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  flipH: z.boolean(),
  flipV: z.boolean(),
});

export function identityMatrix(): Matrix2D {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

export function parseViewBox(viewBox: string): ViewBox | null {
  const parts = viewBox.trim().split(/[\s,]+/);
  if (parts.length !== 4) {
    return null;
  }
  const numbers = parts.map(Number);
  if (numbers.some((value) => !Number.isFinite(value))) {
    return null;
  }
  const [x, y, width, height] = numbers as [number, number, number, number];
  if (width <= 0 || height <= 0) {
    return null;
  }
  return { x, y, width, height };
}

export function multiplyMatrices(left: Matrix2D, right: Matrix2D): Matrix2D {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

export function applyMatrix(matrix: Matrix2D, x: number, y: number): { x: number; y: number } {
  return {
    x: matrix.a * x + matrix.c * y + matrix.e,
    y: matrix.b * x + matrix.d * y + matrix.f,
  };
}

export function isIdentityMatrix(matrix: Matrix2D): boolean {
  return (
    Math.abs(matrix.a - 1) < 1e-9 &&
    Math.abs(matrix.b) < 1e-9 &&
    Math.abs(matrix.c) < 1e-9 &&
    Math.abs(matrix.d - 1) < 1e-9 &&
    Math.abs(matrix.e) < 1e-9 &&
    Math.abs(matrix.f) < 1e-9
  );
}

export function matrixScaleFactor(matrix: Matrix2D): number {
  const determinant = Math.abs(matrix.a * matrix.d - matrix.b * matrix.c);
  return Math.sqrt(determinant);
}

function formatMatrixNumber(value: number): string {
  if (Math.abs(value) < 1e-9) {
    return '0';
  }
  const rounded = Number(value.toFixed(6));
  return String(rounded);
}

export function matrixToSvgString(matrix: Matrix2D): string {
  return `matrix(${[
    matrix.a,
    matrix.b,
    matrix.c,
    matrix.d,
    matrix.e,
    matrix.f,
  ]
    .map(formatMatrixNumber)
    .join(' ')})`;
}

function translateMatrix(tx: number, ty: number): Matrix2D {
  return { a: 1, b: 0, c: 0, d: 1, e: tx, f: ty };
}

function rotateMatrix(degrees: number): Matrix2D {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
}

function scaleMatrix(sx: number, sy: number): Matrix2D {
  return { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
}

function skewXMatrix(degrees: number): Matrix2D {
  return { a: 1, b: 0, c: Math.tan((degrees * Math.PI) / 180), d: 1, e: 0, f: 0 };
}

function skewYMatrix(degrees: number): Matrix2D {
  return { a: 1, b: Math.tan((degrees * Math.PI) / 180), c: 0, d: 1, e: 0, f: 0 };
}

const TRANSFORM_PATTERN = /([a-zA-Z]+)\s*\(([^)]*)\)/g;

export function parseSvgTransform(transform: string | null | undefined): Matrix2D {
  if (!transform || !transform.trim()) {
    return identityMatrix();
  }
  let result = identityMatrix();
  let lastIndex = 0;
  TRANSFORM_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TRANSFORM_PATTERN.exec(transform)) !== null) {
    if (transform.slice(lastIndex, match.index).trim() !== '') {
      throw new Error(`无法解析 transform: ${transform}`);
    }
    lastIndex = TRANSFORM_PATTERN.lastIndex;
    const name = match[1]!.toLowerCase();
    const args = match[2]!
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (args.some((value) => !Number.isFinite(value))) {
      throw new Error(`无法解析 transform 参数: ${transform}`);
    }
    let matrix: Matrix2D;
    if (name === 'matrix' && args.length === 6) {
      matrix = { a: args[0]!, b: args[1]!, c: args[2]!, d: args[3]!, e: args[4]!, f: args[5]! };
    } else if (name === 'translate' && (args.length === 1 || args.length === 2)) {
      matrix = translateMatrix(args[0]!, args[1] ?? 0);
    } else if (name === 'scale' && (args.length === 1 || args.length === 2)) {
      matrix = scaleMatrix(args[0]!, args[1] ?? args[0]!);
    } else if (name === 'rotate' && args.length === 1) {
      matrix = rotateMatrix(args[0]!);
    } else if (name === 'rotate' && args.length === 3) {
      const [angle, cx, cy] = args as [number, number, number];
      matrix = multiplyMatrices(
        translateMatrix(cx, cy),
        multiplyMatrices(rotateMatrix(angle), translateMatrix(-cx, -cy)),
      );
    } else if (name === 'skewx' && args.length === 1) {
      matrix = skewXMatrix(args[0]!);
    } else if (name === 'skewy' && args.length === 1) {
      matrix = skewYMatrix(args[0]!);
    } else {
      throw new Error(`不支持的 transform: ${transform}`);
    }
    result = multiplyMatrices(result, matrix);
  }
  if (transform.slice(lastIndex).trim() !== '') {
    throw new Error(`无法解析 transform: ${transform}`);
  }
  return result;
}

export function composeTransformMatrix(
  viewBoxInput: string | ViewBox,
  transform: TransformLike,
): Matrix2D {
  const viewBox = typeof viewBoxInput === 'string' ? parseViewBox(viewBoxInput) : viewBoxInput;
  if (!viewBox) {
    throw new Error('无效的 viewBox');
  }
  const cx = viewBox.x + viewBox.width / 2;
  const cy = viewBox.y + viewBox.height / 2;
  const dx = (transform.offsetX / 100) * viewBox.width;
  const dy = (transform.offsetY / 100) * viewBox.height;
  const sx = (transform.scale / 100) * (transform.flipH ? -1 : 1);
  const sy = (transform.scale / 100) * (transform.flipV ? -1 : 1);

  const translateToOrigin = translateMatrix(-cx, -cy);
  const scale = scaleMatrix(sx, sy);
  const rotate = rotateMatrix(transform.rotate);
  const translateToCenter = translateMatrix(cx + dx, cy + dy);

  return multiplyMatrices(
    translateToCenter,
    multiplyMatrices(rotate, multiplyMatrices(scale, translateToOrigin)),
  );
}

export function transformToSvgAttribute(
  viewBoxInput: string | ViewBox,
  transform: TransformLike,
): string {
  return matrixToSvgString(composeTransformMatrix(viewBoxInput, transform));
}
