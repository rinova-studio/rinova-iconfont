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

const NON_ICON_TASK_PATTERNS: RegExp[] = [
  /写一篇|写文章|写论文|写周报|写邮件|写故事|写小说|写诗歌|写检讨|写演讲稿/i,
  /翻译成|总结这段|帮我改简历|写一份合同|写代码|写一个函数|写一段\s*(?:代码|脚本|程序)|写\s*sql|写\s*python|写\s*javascript|写\s*typescript/i,
  /(?:帮我|替我|立即|直接)(?:删除|清空|归档|永久删除).*(?:项目|所有图标|全部图标|草稿|成员|账号)/i,
  /(?:帮我|替我|立即|直接)(?:发布|导出|恢复|还原).*(?:版本|备份|整站)/i,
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
  askCount?: boolean;
  mode: 'reply' | 'generate' | 'edit';
  reply?: string;
  concept?: string;
  summary?: string;
  svg?: string;
  candidates: RawAiCandidate[];
}

export function isNonIconTaskPrompt(prompt: string): boolean {
  const normalized = prompt.trim();
  if (!normalized) {
    return false;
  }
  return NON_ICON_TASK_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function isOffTopicIconPrompt(prompt: string): boolean {
  const normalized = prompt.trim();
  if (normalized.length < 2) {
    return true;
  }
  return isNonIconTaskPrompt(normalized);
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

const REPLY_ACTIONS = new Set(['reply', 'chat', 'clarify', 'ask', 'refuse']);

function publicText(raw: unknown): string | undefined {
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

function chatReply(raw: unknown): ParsedAiTurn | undefined {
  const reply = publicText(raw);
  return reply ? { mode: 'reply', reply, candidates: [] } : undefined;
}

// 仅接受完整的一轮。不能从残缺的外层对象中截取内层对象，也不能把解析失败的协议片段当正文。
export function parseAiTurnFromModelOutput(
  rawText: string,
  expected: 'generate' | 'edit' = 'generate',
): ParsedAiTurn | undefined {
  const text = rawText.trim();
  if (!text || text.length > 524288) return undefined;
  let body = text;
  let jsonFence = false;
  if (text.startsWith('```')) {
    if (text.length < 6 || !text.endsWith('```')) return undefined;
    const inner = text.slice(3, -3);
    jsonFence = /^json\b/i.test(inner);
    body = inner.replace(/^(?:json|text|plaintext)\b/i, '').trim();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    if (jsonFence || /```|^["{]|\{\s*["']|"(?:action|reply|candidates|svg)"\s*:/i.test(body)) {
      return undefined;
    }
    // 方括号表情和 Markdown 链接不是 JSON 数组。
    if (body.startsWith('[') && !/^\[[^\[\]{}"\n]+\]/.test(body)) return undefined;
    return chatReply(body);
  }
  if (typeof parsed === 'string') return chatReply(parsed);
  if (typeof parsed === 'number' || typeof parsed === 'boolean') return chatReply(body);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;

  const record = parsed as Record<string, unknown>;
  if ('error' in record || 'encrypted_content' in record || 'redacted_thinking' in record) return undefined;
  if (record.role !== undefined && record.role !== 'assistant') return undefined;
  if (typeof record.type === 'string' && /thinking|reasoning|signature|encrypted|error/i.test(record.type)) {
    return undefined;
  }
  const action = record.action ?? record.mode ?? (record.type === 'message' ? 'reply' : record.type) ?? '';
  if (typeof action !== 'string') return undefined;
  const kind = action.trim().toLowerCase();
  const reply = publicText(record.reply ?? record.message);
  const concept = publicText(record.concept);
  const summary = publicText(record.summary);
  const chatText = record.reply ?? record.message ?? record.content ?? record.text;
  if (kind === 'ask_count' && expected === 'generate' && reply) {
    return { mode: 'reply', askCount: true, reply, candidates: [] };
  }
  if (REPLY_ACTIONS.has(kind) || kind === 'text') {
    // 显式聊天优先，忽略模型夹带的绘图字段。缺少可公开正文时不代写回复。
    return chatReply(chatText);
  }
  if (kind && kind !== expected) return undefined;
  if (kind === 'generate' || (kind === '' && 'candidates' in record)) {
    if (!Array.isArray(record.candidates)) return undefined;
    if (!record.candidates.length) return kind ? undefined : chatReply(chatText);
    return { mode: 'generate', reply, concept, candidates: readCandidates(record, expected === 'generate') };
  }
  if (kind === 'edit' || 'svg' in record) {
    if (typeof record.svg !== 'string' || !record.svg.trim()) return undefined;
    return {
      mode: 'edit', reply, summary: summary ?? reply, svg: record.svg.trim(),
      candidates: readCandidates(record, expected === 'generate'),
    };
  }
  return chatReply(chatText);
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
