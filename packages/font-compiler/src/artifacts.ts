import type { FontConfig, IconSourceKind } from '@rinova/shared';
import { formatUnicodeLabel, isValidFontUnicode } from './fonts.js';
import type {
  CompilerProjectInfo,
  ReleaseIconSnapshot,
  ReleaseManifest,
  ReleaseManifestIcon,
} from './types.js';

const SOURCE_KIND_LABEL: Record<IconSourceKind, string> = {
  local_file: '本地文件',
  paste: '粘贴源码',
  iconify: 'Iconify 图标集',
  custom_url: '自定义在线图标库',
  local_json: '本地 JSON 图标库',
  local_zip: '本地 ZIP 图标库',
  ai: 'AI 创作',
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanText(value: string | undefined, fallback = ''): string {
  if (!value) {
    return fallback;
  }
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

function buildProjectInfo(project: CompilerProjectInfo): CompilerProjectInfo {
  return project.id ? { id: project.id, name: project.name, slug: project.slug } : { name: project.name, slug: project.slug };
}

export function buildManifestIcons(
  icons: ReleaseIconSnapshot[],
  config: FontConfig,
): ReleaseManifestIcon[] {
  return icons.map((icon) => {
    const isFont = icon.mode === 'font';
    const unicode = isFont && isValidFontUnicode(icon.unicode) ? icon.unicode : null;
    return {
      slug: icon.slug,
      displayName: icon.displayName,
      keywords: [...(icon.keywords ?? [])],
      mode: icon.mode,
      svgPath: `svg/${icon.slug}.svg`,
      className: isFont ? `${config.prefix}${icon.slug}` : null,
      unicode,
      unicodeLabel: unicode === null ? null : formatUnicodeLabel(unicode),
      isMulticolor: icon.isMulticolor,
      source: { ...icon.sourceMeta },
    };
  });
}

export interface ManifestBuildParams {
  project: CompilerProjectInfo;
  version: string;
  generatedAt: number;
  icons: ReleaseIconSnapshot[];
  config: FontConfig;
  hasFontIcons: boolean;
  cssPath: string | null;
  fontFiles: string[];
}

export function buildReleaseManifest(params: ManifestBuildParams): ReleaseManifest {
  const manifestIcons = buildManifestIcons(params.icons, params.config);
  return {
    schemaVersion: 1,
    generator: 'rinova-iconfont',
    project: buildProjectInfo(params.project),
    version: params.version,
    generatedAt: new Date(params.generatedAt).toISOString(),
    hasFontIcons: params.hasFontIcons,
    fontConfig: {
      fontName: params.config.fontName,
      baseClass: params.config.baseClass,
      prefix: params.config.prefix,
      fontDir: params.config.fontDir,
      fileName: params.config.fileName,
      formats: [...params.config.formats],
      cssPath: params.hasFontIcons ? params.cssPath : null,
      fontFiles: params.hasFontIcons ? [...params.fontFiles] : [],
    },
    icons: manifestIcons,
  };
}

export interface DemoBuildParams {
  project: CompilerProjectInfo;
  version: string;
  generatedAt: number;
  icons: ReleaseIconSnapshot[];
  config: FontConfig;
  manifestIcons: ReleaseManifestIcon[];
  hasFontIcons: boolean;
  cssPath: string | null;
}

function demoIconCard(
  icon: ReleaseIconSnapshot,
  manifestIcon: ReleaseManifestIcon,
  config: FontConfig,
  hasFontIcons: boolean,
): string {
  const title = escapeHtml(icon.displayName || icon.slug);
  const slug = escapeHtml(icon.slug);
  const imgSrc = `./svg/${encodeURIComponent(icon.slug)}.svg`;
  const alt = escapeHtml(icon.displayName || icon.slug);
  const isFont = icon.mode === 'font' && hasFontIcons;
  const iconClass = isFont ? `${config.baseClass} ${config.prefix}${icon.slug}` : '';
  const tags: string[] = [];
  tags.push(isFont ? '<span class="tag tag-font">字体图标</span>' : '<span class="tag">仅 SVG</span>');
  if (manifestIcon.unicodeLabel) {
    tags.push(`<span class="tag mono">${escapeHtml(manifestIcon.unicodeLabel)}</span>`);
  }
  if (icon.isMulticolor) {
    tags.push('<span class="tag">多色</span>');
  }
  const previews: string[] = [];
  if (isFont) {
    previews.push(
      '<div class="pane"><div class="pane-label">字体图形</div>' +
        `<div class="glyph glyph-font"><i class="${escapeHtml(iconClass)}" aria-hidden="true"></i></div></div>`,
    );
  }
  previews.push(
    '<div class="pane"><div class="pane-label">原色 SVG</div>' +
      `<div class="glyph glyph-svg"><img src="${imgSrc}" alt="${alt}" width="48" height="48"></div></div>`,
  );
  const code = isFont
    ? `<i class="${escapeHtml(iconClass)}"></i>`
    : `<img src="svg/${slug}.svg" alt="${alt}">`;
  const keywords =
    icon.keywords && icon.keywords.length > 0
      ? `<div class="meta">关键词：${escapeHtml(icon.keywords.join('、'))}</div>`
      : '';
  const sourceLine = icon.sourceMeta
    ? `<div class="meta">来源：${escapeHtml(cleanText(icon.sourceMeta.sourceName, '未命名'))} · 许可：${escapeHtml(
        cleanText(icon.sourceMeta.license, '未声明'),
      )}</div>`
    : '';
  return [
    '<article class="card">',
    '  <div class="card-head">',
    `    <div><h2>${title}</h2><div class="slug mono">${slug}</div></div>`,
    `    <div class="tags">${tags.join('')}</div>`,
    '  </div>',
    `  <div class="previews${isFont ? ' previews-pair' : ''}">${previews.join('')}</div>`,
    `  <pre class="code"><code>${escapeHtml(code)}</code></pre>`,
    keywords,
    sourceLine,
    '</article>',
  ].join('\n');
}

export function buildDemoHtml(params: DemoBuildParams): string {
  const projectName = escapeHtml(params.project.name);
  const projectSlug = escapeHtml(params.project.slug);
  const version = escapeHtml(params.version);
  const config = params.config;
  const hasFontIcons = params.hasFontIcons;
  const fontIconSample = params.manifestIcons.find((item) => item.mode === 'font');
  const svgSample = params.manifestIcons[0];
  const usageSteps: string[] = [];
  if (hasFontIcons && params.cssPath) {
    const cssPath = escapeHtml(params.cssPath);
    usageSteps.push(
      `<li>将解压后的全部文件按目录结构一起部署，至少保留 <code>${cssPath}</code>、<code>${escapeHtml(
        config.fontDir || './',
      )}</code> 字体文件与 <code>svg/</code> 目录。</li>`,
    );
    usageSteps.push(
      `<li>在页面中引入字体样式表：<code>&lt;link rel="stylesheet" href="./${cssPath}"&gt;</code></li>`,
    );
    const sample = fontIconSample ?? svgSample;
    if (sample) {
      usageSteps.push(
        `<li>字体图标写法：<code>&lt;i class="${escapeHtml(config.baseClass)} ${escapeHtml(
          config.prefix,
        )}${escapeHtml(sample.slug)}"&gt;&lt;/i&gt;</code></li>`,
      );
    }
    usageSteps.push(
      '<li>仅 SVG 图标无需加载字体，直接使用 <code>&lt;img src="svg/&lt;slug&gt;.svg" alt="..."&gt;</code> 或内联 SVG。</li>',
    );
  } else {
    usageSteps.push(
      '<li>本版本全部图标均为仅 SVG，不生成字体文件与字体 CSS；将 <code>svg/</code>、<code>manifest.json</code> 与示例文件一起部署即可。</li>',
    );
    if (svgSample) {
      usageSteps.push(
        `<li>使用方式：<code>&lt;img src="svg/${escapeHtml(svgSample.slug)}.svg" alt="${escapeHtml(
          svgSample.displayName || svgSample.slug,
        )}"&gt;</code></li>`,
      );
    }
    usageSteps.push('<li>如需字体图标，请在平台中确认单色转换并将图标用途设为字体后重新发布。</li>');
  }
  const fontInfo = hasFontIcons
    ? `字体名 ${escapeHtml(config.fontName)} · 基础 Class ${escapeHtml(config.baseClass)} · 前缀 ${escapeHtml(
        config.prefix,
      )} · 输出格式 ${escapeHtml(config.formats.join(' / '))}`
    : '仅 SVG 版本';
  const cssLink =
    hasFontIcons && params.cssPath
      ? `<link rel="stylesheet" href="./${escapeHtml(params.cssPath)}">`
      : '';
  const cards = params.icons
    .map((icon, index) => {
      const manifestIcon = params.manifestIcons[index];
      if (!manifestIcon) {
        return '';
      }
      return demoIconCard(icon, manifestIcon, config, hasFontIcons);
    })
    .join('\n');
  const generatedAt = escapeHtml(new Date(params.generatedAt).toISOString());
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${projectName} · ${version} 图标示例</title>
${cssLink}
<style>
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: #f4f4f0; color: #111; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; line-height: 1.6; }
.page { max-width: 1120px; margin: 0 auto; padding: 32px 20px 64px; }
header { border: 1px solid #d8d8d2; background: #fff; padding: 24px; }
h1 { margin: 0 0 8px; font-size: 24px; }
.sub { color: #555; font-size: 13px; margin: 4px 0; }
.mono, code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.usage { border: 1px solid #d8d8d2; background: #fff; padding: 20px 24px; margin-top: 16px; }
.usage h2 { margin: 0 0 10px; font-size: 15px; }
.usage ol { margin: 0; padding-left: 20px; font-size: 13px; color: #333; }
.usage li { margin: 4px 0; }
.usage code, .code { background: #f0f0eb; padding: 1px 5px; border: 1px solid #e0e0da; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; margin-top: 16px; }
.card { border: 1px solid #d8d8d2; background: #fff; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.card h2 { margin: 0; font-size: 15px; }
.slug { color: #666; font-size: 12px; }
.tags { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; }
.tag { font-size: 10px; border: 1px solid #c9c9c2; padding: 1px 5px; color: #555; white-space: nowrap; }
.tag-font { border-color: #1f4fff; color: #1f4fff; }
.previews { display: grid; grid-template-columns: 1fr; gap: 8px; }
.previews-pair { grid-template-columns: 1fr 1fr; }
.pane { border: 1px solid #e3e3dd; background: #fafaf7; padding: 8px; text-align: center; }
.pane-label { font-size: 10px; color: #777; margin-bottom: 6px; }
.glyph { display: flex; align-items: center; justify-content: center; min-height: 56px; font-size: 32px; color: #111; }
.glyph-font i { font-size: 36px; line-height: 1; }
.glyph-svg img { display: block; max-width: 56px; max-height: 56px; }
.code { margin: 0; padding: 8px 10px; font-size: 11px; overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
.meta { font-size: 11px; color: #777; }
footer { margin-top: 24px; font-size: 11px; color: #777; }
</style>
</head>
<body>
<div class="page">
<header>
  <h1>${projectName}</h1>
  <div class="sub mono">项目标识 ${projectSlug} · 版本 ${version} · 共 ${params.icons.length} 个图标</div>
  <div class="sub">${fontInfo}</div>
</header>
<section class="usage">
  <h2>接入说明</h2>
  <ol>
${usageSteps.map((step) => `    ${step}`).join('\n')}
  </ol>
</section>
<main class="grid">
${cards}
</main>
<footer>由 Rinova Iconfont 生成 · 生成时间 ${generatedAt} · 本示例页完全离线可用，不依赖任何外部网络资源。</footer>
</div>
</body>
</html>
`;
}

export interface LicenseBuildParams {
  project: CompilerProjectInfo;
  version: string;
  generatedAt: number;
  icons: ReleaseIconSnapshot[];
}

export function buildThirdPartyLicenses(params: LicenseBuildParams): string {
  const lines: string[] = [
    'THIRD_PARTY_LICENSES',
    '====================',
    '',
    `项目：${cleanText(params.project.name, params.project.slug)}（${params.project.slug}）`,
    `版本：${params.version}`,
    `生成时间：${new Date(params.generatedAt).toISOString()}`,
    '',
    '说明：本文件汇总本版本实际使用的图标来源、作者、原始标识与许可信息，作为第三方许可声明骨架，后续版本将补充完整许可正文。',
    '',
  ];
  if (params.icons.length === 0) {
    lines.push('本版本未包含任何图标。');
    return `${lines.join('\n')}\n`;
  }
  lines.push(`图标来源清单（共 ${params.icons.length} 项）：`);
  lines.push('');
  for (const icon of params.icons) {
    const source = icon.sourceMeta;
    const kind = source?.kind ?? 'paste';
    const kindLabel = SOURCE_KIND_LABEL[kind] ?? kind;
    lines.push(`- 图标：${icon.slug}${icon.displayName ? `（${cleanText(icon.displayName)}）` : ''}`);
    lines.push(`  来源类型：${kindLabel}（${kind}）`);
    lines.push(`  来源名称：${cleanText(source?.sourceName, '未命名')}`);
    if (source?.collectionName) {
      lines.push(`  图标集：${cleanText(source.collectionName)}`);
    }
    if (source?.originalId) {
      lines.push(`  原始标识：${cleanText(source.originalId)}`);
    }
    if (source?.author) {
      lines.push(`  作者：${cleanText(source.author)}`);
    }
    lines.push(`  许可：${cleanText(source?.license, '未声明')}`);
    if (source?.licenseUrl) {
      lines.push(`  许可地址：${cleanText(source.licenseUrl)}`);
    }
    if (source?.sourceUrl) {
      lines.push(`  来源地址：${cleanText(source.sourceUrl)}`);
    }
    lines.push(`  文件路径：svg/${icon.slug}.svg`);
    lines.push('');
  }
  return `${lines.join('\n')}`.trimEnd() + '\n';
}
