import type {
  FontConfig,
  FontFormat,
  IconMode,
  IconSourceMeta,
  IconTransform,
} from '@rinova/shared';

export interface CompilerProjectInfo {
  id?: string;
  name: string;
  slug: string;
}

export interface ReleaseIconSnapshot {
  id: string;
  slug: string;
  displayName: string;
  keywords: string[];
  mode: IconMode;
  unicode: number | null;
  isMulticolor: boolean;
  originalSvg: string;
  monochromeSvg: string | null;
  monochromeStale: boolean;
  transform: IconTransform;
  sourceMeta: IconSourceMeta;
}

export interface CompileReleaseInput {
  project: CompilerProjectInfo;
  version: string;
  fontConfig: FontConfig;
  icons: ReleaseIconSnapshot[];
  generatedAt?: number;
}

export interface CompileFontInput {
  fontConfig: FontConfig;
  icons: ReleaseIconSnapshot[];
  version?: string;
  generatedAt?: number;
}

export interface FontCssIcon {
  slug: string;
  unicode: number;
}

export type PreparedGlyphSource = 'monochrome' | 'original';

export interface PreparedFontGlyph {
  svg: string;
  viewBox: string;
  source: PreparedGlyphSource;
  unicode: number;
}

export interface CompiledFontBundle {
  hasFontIcons: boolean;
  formats: FontFormat[];
  files: Record<string, Uint8Array>;
  filePaths: string[];
  css: string | null;
  cssPath: string | null;
  svgFont: string | null;
  ttf: Uint8Array | null;
}

export interface ReleaseManifestFontConfig extends FontConfig {
  cssPath: string | null;
  fontFiles: string[];
}

export interface ReleaseManifestIcon {
  slug: string;
  displayName: string;
  keywords: string[];
  mode: IconMode;
  svgPath: string;
  className: string | null;
  unicode: number | null;
  unicodeLabel: string | null;
  isMulticolor: boolean;
  source: IconSourceMeta;
}

export interface ReleaseManifest {
  schemaVersion: 1;
  generator: 'rinova-iconfont';
  project: CompilerProjectInfo;
  version: string;
  generatedAt: string;
  hasFontIcons: boolean;
  fontConfig: ReleaseManifestFontConfig;
  icons: ReleaseManifestIcon[];
}

export interface CompileReleaseResult {
  zipFileName: string;
  zip: Uint8Array;
  files: Record<string, Uint8Array>;
  filePaths: string[];
  manifest: ReleaseManifest;
  hasFontIcons: boolean;
  fontFiles: string[];
  cssPath: string | null;
}
