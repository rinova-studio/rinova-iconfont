import type { GenerationMetrics } from '../../diagnostics.js';
import { formatFailure, parseObject } from './output-format.js';
import type { AiRegionSelection } from '@rinova/shared';
import {
  initStrokeOutline,
  outlineWithEngine,
  sanitizeSvg,
  SvgEngineError,
} from '@rinova/svg-engine';

const MAX_SVG_BYTES = 64 * 1024;
const MAX_PATH_CHARS = 3000;
const MAX_PRIMITIVES = 48;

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
  feature?: string;
  name: string;
  svg: string;
}

export interface ValidatedAiSvg {
  svg: string;
  pathLength: number;
  outlines?: Outline[];
  repaired: boolean;
}

export interface ParsedAiTurn {
  reply?: string;
  concept?: string;
  candidates: RawAiCandidate[];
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

export function parseCandidatesFromModelOutput(
  rawText: string,
  preserveInvalid = false,
): RawAiCandidate[] {
  if (hasDangerousMarkup(rawText) && !rawText.trim().startsWith('{')) {
    return [];
  }
  const parsed = extractJsonPayload(rawText);
  if (!parsed || typeof parsed !== 'object') {
    return [];
  }
  return readCandidates(parsed as Record<string, unknown>, preserveInvalid);
}

function readCandidates(record: Record<string, unknown>, preserveInvalid: boolean): RawAiCandidate[] {
  const list = Array.isArray(record.candidates)
    ? record.candidates
    : typeof record.svg === 'string'
      ? [{ feature: record.summary, name: typeof record.name === 'string' ? record.name : 'ai-icon', svg: record.svg }]
      : [];

  const result: RawAiCandidate[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') {
      if (preserveInvalid) result.push({ name: '', svg: '' });
      continue;
    }
    const obj = entry as Record<string, unknown>;
    if (typeof obj.svg !== 'string' || !obj.svg.trim().includes('<svg')) {
      if (preserveInvalid) result.push({ name: '', svg: '' });
      continue;
    }
    const name =
      typeof obj.name === 'string' && obj.name.trim().length > 0
        ? obj.name.trim().slice(0, 40)
        : preserveInvalid ? '' : `方案 ${result.length + 1}`;
    const feature =
      typeof obj.feature === 'string' &&
      /^[\p{L}\p{N}# ，。、·/_()+-]{2,40}$/u.test(obj.feature.trim()) &&
      !hasDangerousMarkup(obj.feature)
        ? obj.feature.trim()
        : undefined;
    result.push({ name, feature, svg: obj.svg.trim() });
  }
  return result;
}

export function publicText(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/\r\n/g, '\n').trim();
  if (
    !cleaned || hasDangerousMarkup(cleaned) ||
    /<\/?(?:svg|think|thinking|reasoning|analysis|redacted_thinking)\b/i.test(cleaned) ||
    /\{\s*["'](?:action|mode|reply|candidates|svg|error|reasoning|thinking|encrypted_content|signature)["']\s*:/i.test(cleaned)
  ) {
    return undefined;
  }
  return cleaned;
}

// 仅供已确认的候选生成阶段使用。连接检测另用 parseCandidatesFromModelOutput。
export function parseAiTurnFromModelOutput(rawText: string, metrics?: GenerationMetrics): ParsedAiTurn | undefined {
  try {
    if (rawText.length > 524288) return formatFailure(metrics, 'size');
    const record = parseObject(rawText, metrics) as Record<string, unknown>;
    if (!record || !Array.isArray(record.candidates) || !record.candidates.length) {
      return formatFailure(metrics, 'candidate_shape', 'candidates');
    }
    if ('action' in record && record.action !== 'generate') return formatFailure(metrics, 'scope', 'action');
    if (Object.keys(record).some(key => !['action', 'reply', 'concept', 'candidates'].includes(key))) {
      return formatFailure(metrics, 'schema');
    }
    return { reply: publicText(record.reply), concept: publicText(record.concept),
      candidates: readCandidates(record, true) };
  } catch {
    return undefined;
  }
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

export function validateAndRepairAiSvg(
  rawSvg: string,
  engine?: Engine,
  _region = false,
): ValidatedAiSvg {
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

  if (
    sanitized.viewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .join(' ') !== '0 0 24 24'
  )
    throw new Error('画板须为 24×24');
  const finalSvg = sanitized.sanitizedSvg;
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
    outlines: engine ? measureOutlines(engine, finalSvg) : undefined,
    svg: finalSvg,
    pathLength: complexity.pathLength,
    repaired,
  };
}

type Engine = Awaited<ReturnType<typeof initStrokeOutline>>;
interface Outline {
  signature: string;
  xs: number[];
  ys: number[];
}

function measureOutlines(engine: Engine, svg: string): Outline[] {
  // 与字体导出共用轮廓化，先处理继承、相对曲线、变换与线宽，再对比闭合区域。
  const outlined = outlineWithEngine(svg, engine, true);
  const shapes: Outline[] = [];
  for (const match of outlined.matchAll(/<path d="([^"]+)"[^>]*\/>/g)) {
    const path = engine.pathFromSVG(match[1]!);
    if (path.error) throw new Error('路径无效');
    const xs: number[] = [],
      ys: number[] = [];
    for (const cmd of path.commands) {
      if (cmd.type === 'close') continue;
      xs.push(cmd.x);
      ys.push(cmd.y);
      if (cmd.type === 'quadTo') {
        xs.push(cmd.cx);
        ys.push(cmd.cy);
      }
      if (cmd.type === 'cubicTo') {
        xs.push(cmd.c1x, cmd.c2x);
        ys.push(cmd.c1y, cmd.c2y);
      }
    }
    if (!xs.length || [...xs, ...ys].some((v) => !Number.isFinite(v) || v < 0 || v > 24))
      throw new Error('图形超出画板');
    shapes.push({ signature: match[0], xs, ys });
  }
  if (!shapes.some((p) => p.xs.some((x) => x !== p.xs[0]) && p.ys.some((y) => y !== p.ys[0])))
    throw new Error('无可用轮廓');
  return shapes;
}

export function verifyRegionEditIntegrity(
  before: Outline[],
  after: Outline[],
  selection: AiRegionSelection,
) {
  const { x, y, width, height } = selection;
  // 控制点凸包没有完全落入选区的路径，必须逐条、按顺序原样保留。
  const protectedPaths = (items: Outline[]) =>
    items
      .filter(
        (p) =>
          p.xs.some((v) => v < x || v > x + width) || p.ys.some((v) => v < y || v > y + height),
      )
      .map((p) => p.signature);
  if (JSON.stringify(protectedPaths(before)) !== JSON.stringify(protectedPaths(after)))
    return {
      ok: false,
      reason: '修改超出了选区或无法确认框外一致，原图已保留。请重新框选完整图形。',
    };
  if (JSON.stringify(before) === JSON.stringify(after))
    return { ok: false, reason: '选区内没有有效改动，请调整说明或重新框选' };
  return { ok: true };
}
