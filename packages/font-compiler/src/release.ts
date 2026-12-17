import { posix } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { applyTransformToSvg } from '@rinova/svg-engine';
import { buildDemoHtml, buildReleaseManifest, buildThirdPartyLicenses } from './artifacts.js';
import { FontCompilerError } from './errors.js';
import {
  buildIconFailureError,
  compileFontBundleFromGlyphs,
  formatUnicodeLabel,
  isValidFontUnicode,
  isValidIconSlug,
  prepareFontGlyph,
  resolveFontConfig,
  type CompiledGlyphEntry,
} from './fonts.js';
import type {
  CompileReleaseInput,
  CompileReleaseResult,
  CompiledFontBundle,
  CompilerProjectInfo,
} from './types.js';

const PROJECT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizeProject(project: CompilerProjectInfo): CompilerProjectInfo {
  if (!project || typeof project.name !== 'string' || project.name.trim() === '') {
    throw new FontCompilerError('INVALID_INPUT', '项目名称不能为空');
  }
  const slug = typeof project.slug === 'string' ? project.slug.trim() : '';
  if (slug.length === 0 || slug.length > 48 || !PROJECT_SLUG_PATTERN.test(slug)) {
    throw new FontCompilerError('INVALID_INPUT', '项目标识格式不合法');
  }
  const name = project.name.trim();
  return project.id ? { id: project.id, name, slug } : { name, slug };
}

function normalizeVersion(version: string): string {
  if (typeof version !== 'string' || version.trim() === '') {
    throw new FontCompilerError('INVALID_INPUT', '版本号不能为空');
  }
  const trimmed = version.trim();
  if (/[\\/\u0000-\u001f]/.test(trimmed)) {
    throw new FontCompilerError('INVALID_INPUT', '版本号不能包含路径分隔符或控制字符');
  }
  return trimmed;
}

export async function compileReleaseArtifacts(
  input: CompileReleaseInput,
): Promise<CompileReleaseResult> {
  const project = normalizeProject(input.project);
  const version = normalizeVersion(input.version);
  const icons = input.icons;
  const hasFontIcons = icons.some((icon) => icon.mode === 'font');
  const config = resolveFontConfig(input.fontConfig, hasFontIcons);
  const timestampMs =
    typeof input.generatedAt === 'number' && Number.isFinite(input.generatedAt)
      ? input.generatedAt
      : Date.now();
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
  const slugFailed = new Set<number>();
  const unicodeFailed = new Set<number>();
  for (let index = 0; index < icons.length; index += 1) {
    const icon = icons[index]!;
    if (!isValidIconSlug(icon.slug)) {
      addFailure(index, '英文标识格式不合法');
      slugFailed.add(index);
    } else {
      const previous = slugSeen.get(icon.slug);
      if (previous !== undefined) {
        addFailure(index, `英文标识 "${icon.slug}" 与其他图标重复`);
        slugFailed.add(index);
      } else {
        slugSeen.set(icon.slug, index);
      }
    }
    if (icon.mode === 'font') {
      if (!isValidFontUnicode(icon.unicode)) {
        addFailure(index, '字体图标缺少有效 Unicode 编码（需位于 U+E000–U+F8FF）');
        unicodeFailed.add(index);
      } else {
        const previous = unicodeSeen.get(icon.unicode);
        if (previous !== undefined) {
          addFailure(index, `Unicode 编码 ${formatUnicodeLabel(icon.unicode)} 与其他字体图标重复`);
          unicodeFailed.add(index);
        } else {
          unicodeSeen.set(icon.unicode, index);
        }
      }
    }
  }
  const adjustedSvgs = new Map<number, string>();
  for (let index = 0; index < icons.length; index += 1) {
    if (slugFailed.has(index)) {
      continue;
    }
    const icon = icons[index]!;
    try {
      adjustedSvgs.set(index, applyTransformToSvg(icon.originalSvg, icon.transform));
    } catch (error) {
      addFailure(index, `SVG 调整失败：${errorMessage(error)}`);
    }
  }
  const glyphEntries: CompiledGlyphEntry[] = [];
  for (let index = 0; index < icons.length; index += 1) {
    const icon = icons[index]!;
    if (icon.mode !== 'font' || slugFailed.has(index) || unicodeFailed.has(index)) {
      continue;
    }
    try {
      const glyph = await prepareFontGlyph(icon);
      glyphEntries.push({ icon, glyph });
    } catch (error) {
      addFailure(index, errorMessage(error));
    }
  }
  if (failures.size > 0) {
    throw buildIconFailureError(icons, failures);
  }
  let bundle: CompiledFontBundle = {
    hasFontIcons: false,
    formats: config.formats,
    files: {},
    filePaths: [],
    css: null,
    cssPath: null,
    svgFont: null,
    ttf: null,
  };
  if (hasFontIcons) {
    bundle = await compileFontBundleFromGlyphs(config, glyphEntries, timestampMs);
  }
  const files: Record<string, Uint8Array> = {};
  const filePaths: string[] = [];
  const addFile = (path: string, data: Uint8Array): void => {
    files[path] = data;
    filePaths.push(path);
  };
  for (const path of bundle.filePaths) {
    const data = bundle.files[path];
    if (data) {
      addFile(path, data);
    }
  }
  if (bundle.hasFontIcons && bundle.css !== null && bundle.cssPath !== null) {
    addFile(bundle.cssPath, strToU8(bundle.css));
  }
  for (let index = 0; index < icons.length; index += 1) {
    const icon = icons[index]!;
    const svg = adjustedSvgs.get(index);
    if (svg === undefined) {
      continue;
    }
    addFile(posix.join('svg', `${icon.slug}.svg`), strToU8(svg));
  }
  const manifest = buildReleaseManifest({
    project,
    version,
    generatedAt: timestampMs,
    icons,
    config,
    hasFontIcons: bundle.hasFontIcons,
    cssPath: bundle.cssPath,
    fontFiles: bundle.filePaths,
  });
  const demoHtml = buildDemoHtml({
    project,
    version,
    generatedAt: timestampMs,
    icons,
    config,
    manifestIcons: manifest.icons,
    hasFontIcons: bundle.hasFontIcons,
    cssPath: bundle.cssPath,
  });
  const licenses = buildThirdPartyLicenses({
    project,
    version,
    generatedAt: timestampMs,
    icons,
  });
  addFile('manifest.json', strToU8(`${JSON.stringify(manifest, null, 2)}\n`));
  addFile('demo.html', strToU8(demoHtml));
  addFile('THIRD_PARTY_LICENSES.txt', strToU8(licenses));
  let zip: Uint8Array;
  try {
    zip = zipSync(files);
  } catch (error) {
    throw new FontCompilerError('ZIP_BUILD_FAILED', `ZIP 打包失败：${errorMessage(error)}`);
  }
  return {
    zipFileName: `${project.slug}-${version}.zip`,
    zip,
    files,
    filePaths,
    manifest,
    hasFontIcons: bundle.hasFontIcons,
    fontFiles: bundle.filePaths.map((path) => path),
    cssPath: bundle.cssPath,
  };
}

