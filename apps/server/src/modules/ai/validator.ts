import type { AiRegionSelection } from '@rinova/shared';
import {
  analyzeSvgColors,
  convertToMonochrome,
  sanitizeSvg,
  SvgEngineError,
} from '@rinova/svg-engine';

const MAX_SVG_BYTES = 64 * 1024;
const MAX_PATH_CHARS = 3000;
const MAX_PRIMITIVES = 48;

const OFF_TOPIC_PATTERNS: RegExp[] = [
  /写一篇|写文章|写论文|写周报|写邮件|写故事|写小说|写诗歌|写检讨|写演讲稿/i,
  /翻译成|总结这段|帮我改简历|写一份合同|写代码|写一个函数|写\s*sql|写\s*python|写\s*javascript/i,
  /\b(write\s+an?\s+(article|essay|blog|email|story|poem|report)|summarize\s+this|translate\s+into)\b/i,
];

const DANGEROUS_PATTERNS: RegExp[] = [
  /<script\b/i,
  /<iframe\b/i,
  /<foreignObject\b/i,
  /<html\b/i,
  /<body\b/i,
  /<!doctype/i,
  /\bon[a-z]+\s*=/i,
  /javascript\s*:/i,
  /data\s*:\s*text\/html/i,
  /(?:href|xlink:href)\s*=\s*["']\s*https?:\/\//i,
];

export interface RawAiCandidate {
  name: string;
  svg: string;
}

export interface ValidatedAiSvg {
  svg: string;
  pathLength: number;
  repaired: boolean;
}

export function isOffTopicIconPrompt(prompt: string): boolean {
  const normalized = prompt.trim();
  if (normalized.length < 2) {
    return true;
  }
  return OFF_TOPIC_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function hasDangerousMarkup(content: string): boolean {
  return DANGEROUS_PATTERNS.some((pattern) => pattern.test(content));
}

export function extractJsonPayload(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return null;
  }
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced?.[1]?.trim() ?? trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function parseCandidatesFromModelOutput(rawText: string): RawAiCandidate[] {
  if (hasDangerousMarkup(rawText) && !rawText.trim().startsWith('{')) {
    return [];
  }
  const parsed = extractJsonPayload(rawText);
  if (!parsed || typeof parsed !== 'object') {
    return [];
  }
  const record = parsed as Record<string, unknown>;
  const list = Array.isArray(record.candidates)
    ? record.candidates
    : typeof record.svg === 'string'
      ? [{ name: typeof record.name === 'string' ? record.name : 'ai-icon', svg: record.svg }]
      : [];

  const result: RawAiCandidate[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const obj = entry as Record<string, unknown>;
    if (typeof obj.svg !== 'string' || !obj.svg.trim().includes('<svg')) {
      continue;
    }
    const name =
      typeof obj.name === 'string' && obj.name.trim().length > 0
        ? obj.name.trim().slice(0, 40)
        : `方案 ${result.length + 1}`;
    result.push({ name, svg: obj.svg.trim() });
  }
  return result;
}

function measureSvgComplexity(svg: string): { pathLength: number; primitiveCount: number } {
  let pathLength = 0;
  const dMatches = svg.matchAll(/\bd\s*=\s*["']([^"']*)["']/gi);
  for (const match of dMatches) {
    pathLength += (match[1] ?? '').length;
  }
  const primitiveMatches = svg.match(/<(?:path|circle|rect|line|polygon|polyline|ellipse)\b/gi);
  return {
    pathLength,
    primitiveCount: primitiveMatches ? primitiveMatches.length : 0,
  };
}

function normalizeViewBoxIfMissing(svg: string): { svg: string; changed: boolean } {
  if (/\bviewBox\s*=/i.test(svg)) {
    return { svg, changed: false };
  }
  const next = svg.replace(/<svg\b/i, '<svg viewBox="0 0 24 24"');
  return { svg: next, changed: next !== svg };
}

export function validateAndRepairAiSvg(rawSvg: string): ValidatedAiSvg {
  if (Buffer.byteLength(rawSvg, 'utf8') > MAX_SVG_BYTES) {
    throw new Error('SVG 体积超过 64KB 上限');
  }
  if (hasDangerousMarkup(rawSvg)) {
    throw new Error('检测到脚本、网页或外部引用等危险内容，已拒绝');
  }

  let working = rawSvg.trim();
  let repaired = false;

  const vb = normalizeViewBoxIfMissing(working);
  if (vb.changed) {
    working = vb.svg;
    repaired = true;
  }

  let sanitized;
  try {
    sanitized = sanitizeSvg(working);
  } catch (err) {
    const msg = err instanceof SvgEngineError ? err.message : 'SVG 结构不合法';
    throw new Error(`SVG 校验失败：${msg}`);
  }

  let finalSvg = sanitized.sanitizedSvg;
  const colorInfo = analyzeSvgColors(finalSvg);
  if (colorInfo.isMulticolor) {
    try {
      finalSvg = convertToMonochrome(finalSvg);
      const rechecked = sanitizeSvg(finalSvg);
      finalSvg = rechecked.sanitizedSvg;
      repaired = true;
    } catch {
      throw new Error('包含多色图形且自动转单色失败，不符合字体兼容性要求');
    }
  }

  const complexity = measureSvgComplexity(finalSvg);
  if (complexity.primitiveCount === 0) {
    throw new Error('SVG 不包含有效几何图形');
  }
  if (complexity.primitiveCount > MAX_PRIMITIVES) {
    throw new Error(`图形节点过多（${complexity.primitiveCount} 个，上限 ${MAX_PRIMITIVES}）`);
  }
  if (complexity.pathLength > MAX_PATH_CHARS) {
    throw new Error(`合并路径长度超出上限（${complexity.pathLength} / ${MAX_PATH_CHARS} 字符）`);
  }

  return {
    svg: finalSvg,
    pathLength: complexity.pathLength,
    repaired,
  };
}

interface ElementSignature {
  tag: string;
  normalized: string;
  bbox: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

function parseNumbers(raw: string): number[] {
  const matches = raw.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi);
  if (!matches) {
    return [];
  }
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

function estimatePrimitiveBBox(
  tag: string,
  attrs: string,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const readNum = (name: string): number | null => {
    const m = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(attrs);
    if (!m) {
      return null;
    }
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
  };

  if (tag === 'rect') {
    const x = readNum('x') ?? 0;
    const y = readNum('y') ?? 0;
    const w = readNum('width');
    const h = readNum('height');
    if (w === null || h === null) return null;
    return { minX: x, minY: y, maxX: x + w, maxY: y + h };
  }
  if (tag === 'circle') {
    const cx = readNum('cx') ?? 0;
    const cy = readNum('cy') ?? 0;
    const r = readNum('r');
    if (r === null) return null;
    return { minX: cx - r, minY: cy - r, maxX: cx + r, maxY: cy + r };
  }
  if (tag === 'line') {
    const x1 = readNum('x1');
    const y1 = readNum('y1');
    const x2 = readNum('x2');
    const y2 = readNum('y2');
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
    return {
      minX: Math.min(x1, x2),
      minY: Math.min(y1, y2),
      maxX: Math.max(x1, x2),
      maxY: Math.max(y1, y2),
    };
  }
  if (tag === 'polygon' || tag === 'polyline') {
    const m = /\bpoints\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!m) return null;
    const nums = parseNumbers(m[1]!);
    if (nums.length < 2) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      minX = Math.min(minX, nums[i]!);
      maxX = Math.max(maxX, nums[i]!);
      minY = Math.min(minY, nums[i + 1]!);
      maxY = Math.max(maxY, nums[i + 1]!);
    }
    return { minX, minY, maxX, maxY };
  }
  if (tag === 'path') {
    const m = /\bd\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!m) return null;
    // Only extract reliable absolute coordinates when no relative lowercase commands exist,
    // or approximate from absolute M/L/C/Q coordinates.
    const d = m[1]!;
    if (/[a-z]/.test(d)) {
      return null;
    }
    const nums = parseNumbers(d);
    if (nums.length < 2) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      minX = Math.min(minX, nums[i]!);
      maxX = Math.max(maxX, nums[i]!);
      minY = Math.min(minY, nums[i + 1]!);
      maxY = Math.max(maxY, nums[i + 1]!);
    }
    return { minX, minY, maxX, maxY };
  }
  return null;
}

function extractElementSignatures(svg: string): ElementSignature[] {
  const result: ElementSignature[] = [];
  const regex = /<(path|circle|rect|line|polygon|polyline|ellipse)\b([^>]*)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(svg)) !== null) {
    const tag = match[1]!.toLowerCase();
    const attrs = match[2] ?? '';
    const normalized = `${tag}:${attrs.replace(/\s+/g, ' ').trim()}`;
    result.push({
      tag,
      normalized,
      bbox: estimatePrimitiveBBox(tag, attrs),
    });
  }
  return result;
}

function boxesDisjoint(
  a: { minX: number; minY: number; maxX: number; maxY: number },
  selection: AiRegionSelection,
): boolean {
  const margin = 0.5;
  const sx1 = selection.x - margin;
  const sy1 = selection.y - margin;
  const sx2 = selection.x + selection.width + margin;
  const sy2 = selection.y + selection.height + margin;
  return a.maxX < sx1 || a.minX > sx2 || a.maxY < sy1 || a.minY > sy2;
}

export function verifyRegionEditIntegrity(
  originalSvg: string,
  editedSvg: string,
  selection: AiRegionSelection,
): { ok: boolean; reason?: string } {
  const origEls = extractElementSignatures(originalSvg);
  const nextEls = extractElementSignatures(editedSvg);

  if (nextEls.length === 0) {
    return { ok: false, reason: '局部修改结果为空，已保留原稿' };
  }

  // If the original SVG has multiple elements and some are clearly outside selection,
  // ensure those outside elements are preserved verbatim.
  const protectedOutside = origEls.filter(
    (el) => el.bbox !== null && boxesDisjoint(el.bbox, selection),
  );

  if (protectedOutside.length > 0) {
    const nextNormSet = new Set(nextEls.map((el) => el.normalized));
    const preserved = protectedOutside.filter((el) => nextNormSet.has(el.normalized));
    if (preserved.length < protectedOutside.length) {
      return {
        ok: false,
        reason: '检测到选区外的原有图形被修改，已拒绝越界改动并保留原稿，请重新框选',
      };
    }
  }

  // Also ensure the edit actually changed something
  const origNorms = origEls.map((el) => el.normalized).join('|');
  const nextNorms = nextEls.map((el) => el.normalized).join('|');
  if (origNorms === nextNorms) {
    return {
      ok: false,
      reason: '选区内未检测到有效改动，请调整框选范围或更具体地描述修改意图',
    };
  }

  return { ok: true };
}
