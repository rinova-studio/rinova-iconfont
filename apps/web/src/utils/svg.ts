export function prepareSvgForPreview(svg: string, color?: string | null): string {
  const styleParts = ['width:100%', 'height:100%', 'display:block'];
  if (color) {
    styleParts.push(`color:${color}`);
  }
  let output = svg.replace(/<svg\b([^>]*)>/i, (_match, rawAttrs: string) => {
    const attrs = rawAttrs.replace(/\sstyle="[^"]*"/i, '');
    return `<svg${attrs} style="${styleParts.join(';')}">`;
  });
  output = output.replace(
    /<(path|circle|ellipse|rect|line|polyline|polygon|g)\b([^>]*?)(\/?)>/gi,
    (_match, tag: string, rawAttrs: string, selfClose: string) => {
      let attrs = rawAttrs;
      let hasFill = false;
      let hasStroke = false;
      attrs = attrs.replace(/\bfill="([^"]*)"/gi, (_attr, value: string) => {
        hasFill = true;
        return value.trim().toLowerCase() === 'none' ? 'fill="none"' : 'fill="currentColor"';
      });
      attrs = attrs.replace(/\bstroke="([^"]*)"/gi, (_attr, value: string) => {
        hasStroke = true;
        return value.trim().toLowerCase() === 'none' ? 'stroke="none"' : 'stroke="currentColor"';
      });
      if (!hasFill && !hasStroke) {
        attrs = `${attrs} fill="currentColor"`;
      }
      return `<${tag}${attrs}${selfClose}>`;
    },
  );
  return output;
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
    const attrs = rawAttrs.replace(/\sstyle="[^"]*"/i, '');
    return `<svg${attrs} style="${styleParts.join(';')}">`;
  });
}
