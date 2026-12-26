const PAINT_SHAPE_TAGS = new Set([
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
]);

const HIDDEN_DEF_TAGS = new Set([
  'defs',
  'clippath',
  'mask',
  'filter',
  'lineargradient',
  'radialgradient',
  'pattern',
]);

interface StyleEntry {
  name: string;
  value: string;
}

type PaintKind = 'default' | 'painted' | 'none';

interface PaintFrame {
  tag: string;
  fill: PaintKind;
  stroke: 'none' | 'painted';
  inHiddenDef: boolean;
}

function parseStyleEntries(style: string): StyleEntry[] {
  const entries: StyleEntry[] = [];
  for (const part of style.split(';')) {
    const colon = part.indexOf(':');
    if (colon === -1) {
      continue;
    }
    const name = part.slice(0, colon).trim();
    const value = part.slice(colon + 1).trim();
    if (name && value) {
      entries.push({ name, value });
    }
  }
  return entries;
}

function serializeStyleEntries(entries: readonly StyleEntry[]): string {
  return entries.map((entry) => `${entry.name}:${entry.value}`).join(';');
}

function parseAlphaValue(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }
  if (trimmed.endsWith('%')) {
    const num = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(num) ? num / 100 : null;
  }
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function isTransparentPaint(raw: string): boolean {
  const value = raw.trim().toLowerCase();
  if (!value || value === 'none' || value === 'transparent') {
    return true;
  }
  if (/^#[0-9a-f]{3}0$/.test(value) || /^#[0-9a-f]{6}00$/.test(value)) {
    return true;
  }
  const funcMatch = /^(rgba?|hsla?)\(\s*([^)]+)\)$/.exec(value);
  if (funcMatch) {
    const fn = funcMatch[1]!;
    const body = funcMatch[2]!.trim();
    const slashParts = body.split('/');
    if (slashParts.length === 2) {
      const alpha = parseAlphaValue(slashParts[1]!);
      if (alpha !== null && alpha <= 0) {
        return true;
      }
    } else if (fn === 'rgba' || fn === 'hsla') {
      const commaParts = body.split(',').map((part) => part.trim()).filter(Boolean);
      if (commaParts.length >= 4) {
        const alpha = parseAlphaValue(commaParts[3]!);
        if (alpha !== null && alpha <= 0) {
          return true;
        }
      }
    }
  }
  return false;
}

function isZeroOpacity(raw: string | null | undefined): boolean {
  if (!raw) {
    return false;
  }
  const alpha = parseAlphaValue(raw);
  return alpha !== null && alpha <= 0;
}

function readAttr(attrs: string, name: string): string | null {
  const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(attrs);
  if (!match) {
    return null;
  }
  return match[1] ?? match[2] ?? '';
}

function removeAttr(attrs: string, name: string): string {
  const pattern = new RegExp(`\\s+${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`, 'gi');
  return attrs.replace(pattern, '');
}

function replaceAttr(
  attrs: string,
  name: string,
  transform: (value: string) => string,
): { attrs: string; found: boolean } {
  let found = false;
  const pattern = new RegExp(`(^|\\s)(${name})\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'gi');
  const next = attrs.replace(
    pattern,
    (_full, prefix: string, attrName: string, dq?: string, sq?: string) => {
      found = true;
      const rawValue = dq ?? sq ?? '';
      return `${prefix}${attrName}="${transform(rawValue)}"`;
    },
  );
  return { attrs: next, found };
}

function escapeAttrValue(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function promoteRootStylePaintAttrs(rawAttrs: string): { attrs: string; styleEntries: StyleEntry[] } {
  const styleText = readAttr(rawAttrs, 'style');
  const styleEntries = styleText ? parseStyleEntries(styleText) : [];
  let attrs = removeAttr(rawAttrs, 'style');
  const paintProps = ['fill', 'stroke', 'fill-rule', 'fill-opacity', 'stroke-opacity'];
  for (const prop of paintProps) {
    const entry = [...styleEntries].reverse().find((item) => item.name.toLowerCase() === prop);
    if (entry && readAttr(attrs, prop) === null) {
      attrs = `${attrs} ${prop}="${escapeAttrValue(entry.value)}"`;
    }
  }
  return { attrs, styleEntries };
}

export function prepareSvgForPreview(svg: string, color?: string | null): string {
  const styleParts = ['width:100%', 'height:100%', 'display:block'];
  if (color) {
    styleParts.push(`color:${color}`);
  }
  const rootStyle = styleParts.join(';');

  const stack: PaintFrame[] = [
    {
      tag: '__root__',
      fill: 'default',
      stroke: 'none',
      inHiddenDef: false,
    },
  ];

  const tagPattern = /<(\/?)([A-Za-z][A-Za-z0-9:_-]*)(\s[^>]*?)?(\/?)>/g;

  return svg.replace(
    tagPattern,
    (
      fullMatch: string,
      closingSlash: string,
      rawTag: string,
      rawAttrs = '',
      selfClosingSlash = '',
    ) => {
      const lowerTag = rawTag.toLowerCase();

      if (closingSlash) {
        for (let index = stack.length - 1; index > 0; index -= 1) {
          if (stack[index]!.tag === lowerTag) {
            stack.splice(index);
            break;
          }
        }
        return fullMatch;
      }

      const parent = stack[stack.length - 1]!;
      const selfClosing = selfClosingSlash === '/';
      const inHiddenDef = parent.inHiddenDef || HIDDEN_DEF_TAGS.has(lowerTag);

      if (inHiddenDef) {
        if (!selfClosing) {
          stack.push({
            tag: lowerTag,
            fill: parent.fill,
            stroke: parent.stroke,
            inHiddenDef: true,
          });
        }
        return fullMatch;
      }

      let attrs = rawAttrs;
      let styleEntries: StyleEntry[] = [];

      if (lowerTag === 'svg') {
        const promoted = promoteRootStylePaintAttrs(attrs);
        attrs = promoted.attrs;
      } else {
        const rawStyle = readAttr(attrs, 'style');
        if (rawStyle) {
          styleEntries = parseStyleEntries(rawStyle);
        }
      }

      const styleMap = new Map<string, string>();
      for (const entry of styleEntries) {
        styleMap.set(entry.name.toLowerCase(), entry.value);
      }

      const rawFill = styleMap.get('fill') ?? readAttr(attrs, 'fill');
      const rawStroke = styleMap.get('stroke') ?? readAttr(attrs, 'stroke');
      const rawFillOpacity = styleMap.get('fill-opacity') ?? readAttr(attrs, 'fill-opacity');
      const rawStrokeOpacity = styleMap.get('stroke-opacity') ?? readAttr(attrs, 'stroke-opacity');
      const rawOpacity = styleMap.get('opacity') ?? readAttr(attrs, 'opacity');

      const opacityZero = isZeroOpacity(rawOpacity);
      const fillExplicit = rawFill !== null;
      const strokeExplicit = rawStroke !== null;

      let nextFill: PaintKind = parent.fill;
      if (fillExplicit) {
        nextFill =
          opacityZero || isZeroOpacity(rawFillOpacity) || isTransparentPaint(rawFill)
            ? 'none'
            : 'painted';
      } else if (opacityZero || isZeroOpacity(rawFillOpacity)) {
        nextFill = 'none';
      }

      let nextStroke: 'none' | 'painted' = parent.stroke;
      if (strokeExplicit) {
        nextStroke =
          opacityZero || isZeroOpacity(rawStrokeOpacity) || isTransparentPaint(rawStroke)
            ? 'none'
            : 'painted';
      } else if (opacityZero || isZeroOpacity(rawStrokeOpacity)) {
        nextStroke = 'none';
      }

      const shouldNormalizeTag =
        lowerTag === 'svg' || lowerTag === 'g' || PAINT_SHAPE_TAGS.has(lowerTag);

      if (shouldNormalizeTag) {
        const fillResult = replaceAttr(attrs, 'fill', (value) =>
          opacityZero || isZeroOpacity(rawFillOpacity) || isTransparentPaint(value)
            ? 'none'
            : 'currentColor',
        );
        attrs = fillResult.attrs;

        const strokeResult = replaceAttr(attrs, 'stroke', (value) =>
          opacityZero || isZeroOpacity(rawStrokeOpacity) || isTransparentPaint(value)
            ? 'none'
            : 'currentColor',
        );
        attrs = strokeResult.attrs;

        if (lowerTag !== 'svg' && styleEntries.length > 0) {
          const rewritten = styleEntries.map((entry) => {
            const prop = entry.name.toLowerCase();
            if (prop === 'fill') {
              return {
                name: entry.name,
                value:
                  opacityZero || isZeroOpacity(rawFillOpacity) || isTransparentPaint(entry.value)
                    ? 'none'
                    : 'currentColor',
              };
            }
            if (prop === 'stroke') {
              return {
                name: entry.name,
                value:
                  opacityZero ||
                  isZeroOpacity(rawStrokeOpacity) ||
                  isTransparentPaint(entry.value)
                    ? 'none'
                    : 'currentColor',
              };
            }
            return entry;
          });
          attrs = replaceAttr(attrs, 'style', () => serializeStyleEntries(rewritten)).attrs;
        }

        if (
          PAINT_SHAPE_TAGS.has(lowerTag) &&
          !fillExplicit &&
          !strokeExplicit &&
          nextFill === 'default' &&
          nextStroke === 'none'
        ) {
          attrs = `${attrs} fill="currentColor"`;
        }
      }

      if (lowerTag === 'svg') {
        attrs = `${attrs} style="${rootStyle}"`;
      }

      if (!selfClosing) {
        stack.push({
          tag: lowerTag,
          fill: nextFill,
          stroke: nextStroke,
          inHiddenDef: false,
        });
      }

      return `<${rawTag}${attrs}${selfClosingSlash}>`;
    },
  );
}

export function parseKeywordsInput(value: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of value.split(/[,，]/)) {
    const keyword = part.trim();
    if (!keyword || seen.has(keyword)) {
      continue;
    }
    seen.add(keyword);
    result.push(keyword);
  }
  return result;
}

export function prepareOriginalSvgForPreview(svg: string, color?: string | null): string {
  const styleParts = ['width:100%', 'height:100%', 'display:block'];
  if (color) {
    styleParts.push(`color:${color}`);
  }
  return svg.replace(/<svg\b([^>]*)>/i, (_match, rawAttrs: string) => {
    const { attrs } = promoteRootStylePaintAttrs(rawAttrs);
    return `<svg${attrs} style="${styleParts.join(';')}">`;
  });
}

function normalizePreviewColorToken(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'currentcolor' || isTransparentPaint(trimmed)) {
    return null;
  }
  if (trimmed === 'black') {
    return '#000000';
  }
  if (trimmed === 'white') {
    return '#ffffff';
  }
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return `#${trimmed
      .slice(1)
      .split('')
      .map((c) => `${c}${c}`)
      .join('')}`;
  }
  if (/^#[0-9a-f]{4}$/.test(trimmed)) {
    return `#${trimmed
      .slice(1)
      .split('')
      .map((c) => `${c}${c}`)
      .join('')}`;
  }
  const rgbMatch = /^rgba?\(\s*([^)]+)\)$/.exec(trimmed);
  if (rgbMatch) {
    const nums = rgbMatch[1]!
      .trim()
      .split(/[\s,/]+/)
      .filter(Boolean);
    if (nums.length >= 3) {
      const toHex = (part: string): string | null => {
        const val = part.endsWith('%')
          ? (Number.parseFloat(part.slice(0, -1)) / 100) * 255
          : Number.parseFloat(part);
        if (!Number.isFinite(val)) return null;
        return Math.max(0, Math.min(255, Math.round(val)))
          .toString(16)
          .padStart(2, '0');
      };
      const r = toHex(nums[0]!);
      const g = toHex(nums[1]!);
      const b = toHex(nums[2]!);
      if (r && g && b) {
        return `#${r}${g}${b}`;
      }
    }
  }
  return trimmed.replace(/\s+/g, ' ');
}

export function collectAiPreviewColors(svg: string): { hasGradient: boolean; colors: Set<string> } {
  const hasGradient =
    /<(?:lineargradient|radialgradient)\b/i.test(svg) ||
    /\b(?:fill|stroke)\s*[:=]\s*["']?\s*url\(\s*['"]?#/i.test(svg);
  const colors = new Set<string>();
  const attrPattern = /\b(fill|stroke|stop-color)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const match of svg.matchAll(attrPattern)) {
    const rawVal = match[2] ?? match[3] ?? '';
    if (/^url\(/i.test(rawVal.trim())) continue;
    const token = normalizePreviewColorToken(rawVal);
    if (token) colors.add(token);
  }
  const stylePattern = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const match of svg.matchAll(stylePattern)) {
    const styleText = match[1] ?? match[2] ?? '';
    for (const entry of parseStyleEntries(styleText)) {
      const prop = entry.name.toLowerCase();
      if (prop !== 'fill' && prop !== 'stroke' && prop !== 'stop-color') continue;
      if (/^url\(/i.test(entry.value.trim())) continue;
      const token = normalizePreviewColorToken(entry.value);
      if (token) colors.add(token);
    }
  }
  return { hasGradient, colors };
}

export function isMulticolorAiSvg(svg: string): boolean {
  const { hasGradient, colors } = collectAiPreviewColors(svg);
  return hasGradient || colors.size > 1;
}

export function shouldPreserveAiSvgColor(svg: string): boolean {
  const { hasGradient, colors } = collectAiPreviewColors(svg);
  if (hasGradient || colors.size > 1) {
    return true;
  }
  for (const color of colors) {
    if (color !== '#000000' && color !== '#000000ff') {
      return true;
    }
  }
  return false;
}
