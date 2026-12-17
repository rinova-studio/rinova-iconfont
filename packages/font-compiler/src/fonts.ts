import { posix } from 'node:path';
import { Readable } from 'node:stream';
import { DOMParser, XMLSerializer, type Node } from '@xmldom/xmldom';
import {
  fontConfigSchema,
  matrixToSvgString,
  parseViewBox,
  type FontConfig,
  type FontFormat,
  type Matrix2D,
} from '@rinova/shared';
import { applyTransformToSvg, outlineStrokes } from '@rinova/svg-engine';
import { SVGIcons2SVGFontStream } from 'svgicons2svgfont';
import svg2ttf from 'svg2ttf';
import ttf2woff from 'ttf2woff';
import wawoff2 from 'wawoff2';
import { FontCompilerError, type FontCompileIconFailure } from './errors.js';
import type {
  CompiledFontBundle,
  CompileFontInput,
  FontCssIcon,
  PreparedFontGlyph,
  ReleaseIconSnapshot,
} from './types.js';

const FONT_FORMAT_CSS_LABEL: Record<FontFormat, string> = {
  woff2: 'woff2',
  woff: 'woff',
  ttf: 'truetype',
};

const FONT_UNICODE_MIN = 0xe000;
const FONT_UNICODE_MAX = 0xf8ff;
const ICON_SLUG_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

interface GlyphStream extends Readable {
  metadata?: {
    name: string;
    unicode: string[];
  };
}

export interface CompiledGlyphEntry {
  icon: ReleaseIconSnapshot;
  glyph: PreparedFontGlyph;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isValidIconSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && slug.length <= 64 && ICON_SLUG_PATTERN.test(slug);
}

export function isValidFontUnicode(unicode: unknown): unicode is number {
  return (
    typeof unicode === 'number' &&
    Number.isInteger(unicode) &&
    unicode >= FONT_UNICODE_MIN &&
    unicode <= FONT_UNICODE_MAX
  );
}

export function formatUnicodeLabel(unicode: number): string {
  return `U+${unicode.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function buildIconFailureError(
  icons: ReleaseIconSnapshot[],
  failuresByIndex: Map<number, string[]>,
): FontCompilerError {
  const ordered = Array.from(failuresByIndex.entries()).sort((left, right) => left[0] - right[0]);
  const failures: FontCompileIconFailure[] = [];
  for (const [index, reasons] of ordered) {
    const icon = icons[index];
    if (!icon) {
      continue;
    }
    failures.push({
      iconId: icon.id,
      slug: icon.slug,
      reason: reasons.join('；'),
    });
  }
  const summary = failures.map((item) => `${item.slug}（${item.iconId}）：${item.reason}`).join('；');
  return new FontCompilerError('ICON_COMPILE_FAILED', `图标编译失败：${summary}`, failures);
}

export function resolveFontConfig(fontConfig: FontConfig, requireFormats: boolean): FontConfig {
  const parsed = fontConfigSchema.safeParse(fontConfig);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join('.') : 'fontConfig';
        return `${path}: ${issue.message}`;
      })
      .join('；');
    throw new FontCompilerError('INVALID_FONT_CONFIG', `字体配置不合法：${detail}`);
  }
  const config = parsed.data;
  if (requireFormats && config.formats.length === 0) {
    throw new FontCompilerError(
      'INVALID_FONT_CONFIG',
      '存在字体图标时至少选择 WOFF2、WOFF、TTF 中的一种格式',
    );
  }
  return config;
}

export function fontFilePath(config: FontConfig, format: FontFormat): string {
  return posix.join(config.fontDir, `${config.fileName}.${format}`);
}

export function cssFilePath(config: FontConfig): string {
  return `${config.fileName}.css`;
}

function cssString(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\d ')
    .replace(/\n/g, '\\a ');
  return `"${escaped}"`;
}

export function buildFontCss(config: FontConfig, fontIcons: FontCssIcon[]): string {
  const normalized = resolveFontConfig(config, true);
  const fontFamily = cssString(normalized.fontName);
  const sources = normalized.formats.map((format) => {
    const path = fontFilePath(normalized, format);
    return `url("${path}") format("${FONT_FORMAT_CSS_LABEL[format]}")`;
  });
  const lines: string[] = [
    '@font-face {',
    `  font-family: ${fontFamily};`,
    normalized.formats.length > 0
      ? `  src: ${sources.join(',\n       ')};`
      : '  src: ;',
    '  font-weight: normal;',
    '  font-style: normal;',
    '  font-display: block;',
    '}',
    '',
    `.${normalized.baseClass} {`,
    `  font-family: ${fontFamily} !important;`,
    '  font-style: normal;',
    '  font-weight: normal;',
    '  font-variant: normal;',
    '  text-transform: none;',
    '  line-height: 1;',
    '  display: inline-block;',
    '  -webkit-font-smoothing: antialiased;',
    '  -moz-osx-font-smoothing: grayscale;',
    '}',
  ];
  for (const icon of fontIcons) {
    const hex = icon.unicode.toString(16).toLowerCase().padStart(4, '0');
    lines.push('');
    lines.push(`.${normalized.prefix}${icon.slug}::before { content: "\\${hex}"; }`);
  }
  return `${lines.join('\n')}\n`;
}

function normalizeOutlinedGlyph(outlined: string): string {
  let doc;
  try {
    doc = new DOMParser({ onError: () => undefined }).parseFromString(outlined, 'image/svg+xml');
  } catch {
    throw new Error('无法解析轮廓化后的 SVG');
  }
  const root = doc.documentElement;
  if (!root || root.tagName !== 'svg') {
    throw new Error('轮廓化结果缺少有效 SVG 根节点');
  }
  const viewBox = parseViewBox(root.getAttribute('viewBox') ?? '');
  if (!viewBox) {
    throw new Error('轮廓化结果缺少有效 viewBox');
  }
  const maxSide = Math.max(viewBox.width, viewBox.height);
  if (!(maxSide > 0)) {
    throw new Error('轮廓化结果画布尺寸无效');
  }
  const scale = 1000 / maxSide;
  const tx = (1000 - viewBox.width * scale) / 2 - viewBox.x * scale;
  const ty = (1000 - viewBox.height * scale) / 2 - viewBox.y * scale;
  const matrix: Matrix2D = { a: scale, b: 0, c: 0, d: scale, e: tx, f: ty };
  const ownerDocument = root.ownerDocument;
  if (!ownerDocument) {
    throw new Error('轮廓化结果缺少文档上下文');
  }
  const group = ownerDocument.createElement('g');
  group.setAttribute('transform', matrixToSvgString(matrix));
  const children: Node[] = [];
  for (let index = 0; index < root.childNodes.length; index += 1) {
    const child = root.childNodes.item(index);
    if (child) {
      children.push(child);
    }
  }
  for (const child of children) {
    root.removeChild(child);
    group.appendChild(child);
  }
  root.appendChild(group);
  root.setAttribute('viewBox', '0 0 1000 1000');
  root.removeAttribute('width');
  root.removeAttribute('height');
  if (!root.getAttribute('xmlns')) {
    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  return new XMLSerializer().serializeToString(root);
}

export async function prepareFontGlyph(icon: ReleaseIconSnapshot): Promise<PreparedFontGlyph> {
  if (icon.mode !== 'font') {
    throw new Error('仅字体模式图标可生成字形');
  }
  let sourceSvg: string;
  let source: PreparedFontGlyph['source'];
  if (icon.isMulticolor) {
    if (icon.monochromeStale) {
      throw new Error('单色转换结果已过期，请重新确认单色转换后再发布');
    }
    if (!icon.monochromeSvg || icon.monochromeSvg.trim() === '') {
      throw new Error('多色图标尚未确认单色转换结果，无法生成字体');
    }
    sourceSvg = icon.monochromeSvg;
    source = 'monochrome';
  } else {
    if (!icon.originalSvg || icon.originalSvg.trim() === '') {
      throw new Error('图标原始 SVG 为空，无法生成字体');
    }
    sourceSvg = icon.originalSvg;
    source = 'original';
  }
  if (!isValidFontUnicode(icon.unicode)) {
    throw new Error('字体图标缺少有效 Unicode 编码');
  }
  let transformed: string;
  try {
    transformed = applyTransformToSvg(sourceSvg, icon.transform);
  } catch (error) {
    throw new Error(`应用图形微调失败：${errorMessage(error)}`);
  }
  let outlined: string;
  try {
    outlined = await outlineStrokes(transformed);
  } catch (error) {
    throw new Error(`描边转轮廓失败：${errorMessage(error)}`);
  }
  let normalized: string;
  try {
    normalized = normalizeOutlinedGlyph(outlined);
  } catch (error) {
    throw new Error(`字形归一化失败：${errorMessage(error)}`);
  }
  return {
    svg: normalized,
    viewBox: '0 0 1000 1000',
    source,
    unicode: icon.unicode,
  };
}

function buildSvgFont(config: FontConfig, entries: CompiledGlyphEntry[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const fontStream = new SVGIcons2SVGFontStream({
      fontName: config.fontName,
      fontId: config.fileName,
      fontHeight: 1000,
      ascent: 850,
      descent: 150,
      fixedWidth: true,
      normalize: false,
      centerHorizontally: false,
      centerVertically: false,
      round: 10e12,
      metadata: '',
    });
    const chunks: Buffer[] = [];
    let settled = false;
    const fail = (error: unknown): void => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    fontStream.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
    });
    fontStream.on('error', fail);
    fontStream.on('end', () => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    for (const entry of entries) {
      const glyphStream = new Readable({
        read() {
          this.push(Buffer.from(entry.glyph.svg, 'utf8'));
          this.push(null);
        },
      }) as GlyphStream;
      glyphStream.metadata = {
        name: entry.icon.slug,
        unicode: [String.fromCodePoint(entry.glyph.unicode)],
      };
      fontStream.write(glyphStream);
    }
    fontStream.end();
  });
}

export async function compileFontBundleFromGlyphs(
  config: FontConfig,
  entries: CompiledGlyphEntry[],
  timestampMs: number,
): Promise<CompiledFontBundle> {
  if (entries.length === 0) {
    return {
      hasFontIcons: false,
      formats: config.formats,
      files: {},
      filePaths: [],
      css: null,
      cssPath: null,
      svgFont: null,
      ttf: null,
    };
  }
  let svgFont: string;
  try {
    svgFont = await buildSvgFont(config, entries);
  } catch (error) {
    throw new FontCompilerError('FONT_BUILD_FAILED', `SVG Font 生成失败：${errorMessage(error)}`);
  }
  let ttf: Uint8Array;
  try {
    const ttfResult = svg2ttf(svgFont, { ts: String(Math.floor(timestampMs / 1000)) });
    ttf = Uint8Array.from(ttfResult.toArray());
  } catch (error) {
    throw new FontCompilerError('FONT_BUILD_FAILED', `TTF 生成失败：${errorMessage(error)}`);
  }
  const files: Record<string, Uint8Array> = {};
  const filePaths: string[] = [];
  for (const format of config.formats) {
    const path = fontFilePath(config, format);
    let data: Uint8Array;
    try {
      if (format === 'woff2') {
        const woff2Result = await wawoff2.compress(ttf);
        data = Uint8Array.from(woff2Result);
      } else if (format === 'woff') {
        const woffResult = ttf2woff(ttf, {});
        data = Uint8Array.from(woffResult);
      } else {
        data = ttf;
      }
    } catch (error) {
      throw new FontCompilerError(
        'FONT_BUILD_FAILED',
        `${format.toUpperCase()} 生成失败：${errorMessage(error)}`,
      );
    }
    files[path] = data;
    filePaths.push(path);
  }
  const css = buildFontCss(
    config,
    entries.map((entry) => ({ slug: entry.icon.slug, unicode: entry.glyph.unicode })),
  );
  return {
    hasFontIcons: true,
    formats: config.formats,
    files,
    filePaths,
    css,
    cssPath: cssFilePath(config),
    svgFont,
    ttf,
  };
}

export async function compileFontFiles(input: CompileFontInput): Promise<CompiledFontBundle> {
  const fontIcons = input.icons.filter((icon) => icon.mode === 'font');
  const hasFontIcons = fontIcons.length > 0;
  const config = resolveFontConfig(input.fontConfig, hasFontIcons);
  if (!hasFontIcons) {
    return {
      hasFontIcons: false,
      formats: config.formats,
      files: {},
      filePaths: [],
      css: null,
      cssPath: null,
      svgFont: null,
      ttf: null,
    };
  }
  const failures = new Map<number, string[]>();
  const addFailure = (index: number, reason: string): void => {
    const list = failures.get(index);
    if (list) {
      list.push(reason);
    } else {
      failures.set(index, [reason]);
    }
  };
  const slugSeen = new Map<string, number>();
  const unicodeSeen = new Map<number, number>();
  for (let index = 0; index < fontIcons.length; index += 1) {
    const icon = fontIcons[index]!;
    if (!isValidIconSlug(icon.slug)) {
      addFailure(index, '英文标识格式不合法');
    } else if (slugSeen.has(icon.slug)) {
      addFailure(index, `英文标识 "${icon.slug}" 与其他字体图标重复`);
    } else {
      slugSeen.set(icon.slug, index);
    }
    if (!isValidFontUnicode(icon.unicode)) {
      addFailure(index, '字体图标缺少有效 Unicode 编码');
    } else if (unicodeSeen.has(icon.unicode)) {
      addFailure(index, `Unicode 编码 ${formatUnicodeLabel(icon.unicode)} 与其他字体图标重复`);
    } else {
      unicodeSeen.set(icon.unicode, index);
    }
  }
  if (failures.size > 0) {
    throw buildIconFailureError(fontIcons, failures);
  }
  const entries: CompiledGlyphEntry[] = [];
  for (let index = 0; index < fontIcons.length; index += 1) {
    const icon = fontIcons[index]!;
    try {
      const glyph = await prepareFontGlyph(icon);
      entries.push({ icon, glyph });
    } catch (error) {
      addFailure(index, errorMessage(error));
    }
  }
  if (failures.size > 0) {
    throw buildIconFailureError(fontIcons, failures);
  }
  return compileFontBundleFromGlyphs(config, entries, input.generatedAt ?? Date.now());
}
