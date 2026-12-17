import {
  DEFAULT_TRANSFORM,
  composeTransformMatrix,
  isIdentityMatrix,
  matrixToSvgString,
  normalizeFontDir,
  parseViewBox,
  type FontConfig,
  type IconItem,
  type IconTransform,
  type ViewBox,
} from '@rinova/shared';

export interface PreviewGlyph {
  svg: string;
  preserveColor: boolean;
}

function parseRootViewBox(attrs: string): ViewBox | null {
  const viewBoxMatch = /viewBox\s*=\s*["']([^"']*)["']/i.exec(attrs);
  if (viewBoxMatch) {
    const parsed = parseViewBox(viewBoxMatch[1]!);
    if (parsed) {
      return parsed;
    }
  }
  const width = Number.parseFloat(/\bwidth\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? '');
  const height = Number.parseFloat(/\bheight\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? '');
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { x: 0, y: 0, width, height };
  }
  return null;
}

export function applyTransformToSvgSource(svg: string, transform: IconTransform): string {
  const rootMatch = /<svg\b([^>]*)>([\s\S]*)<\/svg>/i.exec(svg);
  if (!rootMatch) {
    return svg;
  }
  const attrs = rootMatch[1] ?? '';
  const inner = rootMatch[2] ?? '';
  const viewBox = parseRootViewBox(attrs);
  if (!viewBox) {
    return svg;
  }
  const matrix = composeTransformMatrix(viewBox, transform);
  if (isIdentityMatrix(matrix)) {
    return svg;
  }
  return `<svg${attrs}><g transform="${matrixToSvgString(matrix)}">${inner}</g></svg>`;
}

export type PreviewIconSource = Pick<
  IconItem,
  'mode' | 'isMulticolor' | 'monochromeSvg' | 'originalSvg' | 'transform'
>;

export function getReleaseIconPreview(icon: PreviewIconSource): PreviewGlyph {
  if (icon.mode === 'font') {
    const base =
      icon.isMulticolor && icon.monochromeSvg ? icon.monochromeSvg : icon.originalSvg;
    return {
      svg: applyTransformToSvgSource(base, icon.transform),
      preserveColor: false,
    };
  }
  return {
    svg: applyTransformToSvgSource(icon.originalSvg, icon.transform),
    preserveColor: true,
  };
}

export function getIconPreview(icon: IconItem): PreviewGlyph {
  return getReleaseIconPreview(icon);
}

export function getDrawerPreview(
  icon: IconItem,
  transform: IconTransform,
  view: 'font' | 'original',
): PreviewGlyph {
  if (view === 'original') {
    return { svg: icon.originalSvg, preserveColor: true };
  }
  if (icon.mode === 'font') {
    const base =
      icon.isMulticolor && icon.monochromeSvg ? icon.monochromeSvg : icon.originalSvg;
    return {
      svg: applyTransformToSvgSource(base, transform),
      preserveColor: false,
    };
  }
  return {
    svg: applyTransformToSvgSource(icon.originalSvg, transform),
    preserveColor: true,
  };
}

export function isDefaultTransform(transform: IconTransform): boolean {
  return (
    transform.scale === DEFAULT_TRANSFORM.scale &&
    transform.offsetX === DEFAULT_TRANSFORM.offsetX &&
    transform.offsetY === DEFAULT_TRANSFORM.offsetY &&
    transform.rotate === DEFAULT_TRANSFORM.rotate &&
    transform.flipH === DEFAULT_TRANSFORM.flipH &&
    transform.flipV === DEFAULT_TRANSFORM.flipV
  );
}

export function isSameTransform(left: IconTransform, right: IconTransform): boolean {
  return (
    left.scale === right.scale &&
    left.offsetX === right.offsetX &&
    left.offsetY === right.offsetY &&
    left.rotate === right.rotate &&
    left.flipH === right.flipH &&
    left.flipV === right.flipV
  );
}

export function formatTransformSummary(transform: IconTransform): string {
  const flips = [transform.flipH ? 'H' : '', transform.flipV ? 'V' : ''].filter(Boolean).join('');
  const flipText = flips ? ` · 翻转 ${flips}` : '';
  return `${transform.scale}% · (${transform.offsetX}%, ${transform.offsetY}%) · ${transform.rotate}°${flipText}`;
}

const FONT_FORMAT_ORDER = ['woff2', 'woff', 'ttf'] as const;
const FONT_FORMAT_MIME: Record<(typeof FONT_FORMAT_ORDER)[number], string> = {
  woff2: 'woff2',
  woff: 'woff',
  ttf: 'truetype',
};

export interface FontCssOptions {
  hasFontIcons: boolean;
  sampleSlug?: string | null;
  sampleUnicode?: number | null;
}

export function buildFontFaceCss(config: FontConfig, options: FontCssOptions): string {
  if (!options.hasFontIcons) {
    return '/* 当前项目全部为仅 SVG 图标，不生成字体文件与字体 CSS。 */';
  }
  const fontName = config.fontName.trim() || 'iconfont';
  const baseClass = config.baseClass.trim() || 'iconfont';
  const prefix = config.prefix.trim() || 'icon-';
  const normalizedDir = normalizeFontDir(config.fontDir);
  const dir = normalizedDir ?? config.fontDir.trim();
  const dirPrefix = dir && !dir.endsWith('/') ? `${dir}/` : dir;
  const fileName = config.fileName.trim() || 'iconfont';
  const sources = FONT_FORMAT_ORDER.filter((format) => config.formats.includes(format)).map(
    (format) => `url("${dirPrefix}${fileName}.${format}") format("${FONT_FORMAT_MIME[format]}")`,
  );
  const sampleSlug = options.sampleSlug ?? 'home';
  const unicode = options.sampleUnicode ?? 0xe001;
  const unicodeEscape = unicode.toString(16).toLowerCase().padStart(4, '0');
  const lines = [
    '@font-face {',
    `  font-family: "${fontName}";`,
    sources.length > 0
      ? `  src: ${sources.join(',\n       ')};`
      : '  /* 请至少选择一种输出字体格式 */',
    '}',
    `.${baseClass} { font-family: "${fontName}" !important; }`,
    `.${prefix}${sampleSlug}::before { content: "\\${unicodeEscape}"; }`,
    `/* 示例：<i class="${baseClass} ${prefix}${sampleSlug}"></i> */`,
  ];
  return lines.join('\n');
}
