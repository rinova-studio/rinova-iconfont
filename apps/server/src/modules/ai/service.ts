import {
  ERROR_CODES,
  AiFrameError,
  createUlid,
  suggestSlugFromFileName,
  type AiCandidate,
  type AiConfigSummary,
  type AiConfigToggleInput,
  type AiConfigUpdateInput,
  type AiEditIconInput,
  type AiEditRegionInput,
  type AiEditRegionResponse,
  type AiGenerateInput,
  type AiGenerateResponse,
  type AiGenerationEvent,
  type AiListModelsInput,
  type AiListModelsResponse,
  type AiCatalog,
  type AiChange,
  type AiStatusResponse,
  type AiTestResult,
} from '@rinova/shared';
import { and, eq } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { projectIcons } from '../../db/schema.js';
import type { GenerationMetrics } from '../../diagnostics.js';
import { AppError } from '../../errors.js';
import { redactSecretFromText } from './crypto.js';
import { candidateStream } from './candidate-stream.js';
import {
  AiStreamInterrupted,
  streamAiProvider,
  callAiProvider,
  type AiFetchFn,
} from './provider.js';
import {
  type RawAiCandidate,
  isNonIconTaskPrompt,
  parseAiTurnFromModelOutput,
  parseCandidatesFromModelOutput,
  sanitizePublicReplyText,
  validateAndRepairAiSvg,
  verifyRegionEditIntegrity,
} from './validator.js';

import { createCatalog } from './catalog.js';
import { computeGraphicHash, initStrokeOutline } from '@rinova/svg-engine';

export interface AiService {
  getCatalog(): AiCatalog;
  mutate(revision: number, change: AiChange): Promise<AiCatalog>;
  getAdminConfig(): AiConfigSummary;
  updateAdminConfig(input: AiConfigUpdateInput): AiConfigSummary;
  listAdminModels(input: AiListModelsInput): Promise<AiListModelsResponse>;
  testAdminConfig(): Promise<{ config: AiConfigSummary; result: AiTestResult }>;
  toggleAdminConfig(input: AiConfigToggleInput): AiConfigSummary;
  getPublicStatus(): AiStatusResponse;
  generateCandidates(
    input: AiGenerateInput,
    signal?: AbortSignal,
    emit?: (event: AiGenerationEvent) => void,
    metrics?: GenerationMetrics,
  ): Promise<AiGenerateResponse>;
  editRegion(
    input: AiEditRegionInput | AiEditIconInput,
    signal?: AbortSignal,
    emit?: (event: AiGenerationEvent) => void,
    metrics?: GenerationMetrics,
  ): Promise<AiEditRegionResponse>;
}

export interface AiServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  secret: string;
  fetchFn?: AiFetchFn;
}

const SAFE_SCOPE_REFUSAL =
  '我可以在这里陪你自由聊天、探讨创意与配色，但在执行任务方面仅支持生成或修改 SVG 图标，无法代写内容或执行其他操作。';

const MAX_REASONING_CHARS = 8000;

function scrubSecretText(text: string, apiKey: string | null | undefined): string {
  const redacted = redactSecretFromText(text, apiKey);
  if (apiKey && redacted.includes(apiKey)) {
    return redacted.split(apiKey).join('[REDACTED]');
  }
  return redacted;
}

function createReasoningTracker(
  apiKey: string | null | undefined,
  emit?: (event: AiGenerationEvent) => void,
  onFirstActivity?: () => void,
) {
  let raw = '';
  let lastPublished = '';
  return {
    push(delta: string) {
      if (!delta) return;
      onFirstActivity?.();
      if (raw.length < MAX_REASONING_CHARS) {
        raw = (raw + delta).slice(0, MAX_REASONING_CHARS);
      }
      const cleaned = scrubSecretText(raw.replace(/\r\n/g, '\n'), apiKey).trimStart();
      if (!cleaned.trim() || cleaned === lastPublished) return;
      lastPublished = cleaned;
      emit?.({ type: 'reasoning', text: cleaned });
    },
    value(): string | undefined {
      const cleaned = scrubSecretText(raw.replace(/\r\n/g, '\n'), apiKey).trim();
      return cleaned || undefined;
    },
  };
}

function createEditReplyStream(
  apiKey: string | null | undefined,
  allowStreamingReply: boolean,
  emit?: (event: AiGenerationEvent) => void,
) {
  let text = '';
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let responding = false;
  let replyStart = -1;
  let published = '';

  function publishSlice(end: number) {
    if (!allowStreamingReply || replyStart < 0 || end === replyStart + 1) return;
    if (end - replyStart > 8192) {
      replyStart = -1;
      return;
    }
    let decoded = '';
    try {
      decoded = JSON.parse(text.slice(replyStart, end) + '"');
    } catch {
      return;
    }
    const clean = sanitizePublicReplyText(scrubSecretText(decoded, apiKey));
    if (clean && clean !== published) {
      published = clean;
      emit?.({ type: 'reply', text: clean });
    }
  }

  return {
    push(delta: string) {
      if (!responding) {
        responding = true;
        emit?.({ type: 'activity' });
      }
      if (!delta) return;
      if (text.length + delta.length > 524288) throw new AiStreamInterrupted('format');
      const start = text.length;
      text += delta;
      for (let i = start; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
          if (escaped) escaped = false;
          else if (c === '\\') escaped = true;
          else if (c === '"') {
            publishSlice(i);
            replyStart = -1;
            quoted = false;
          }
          continue;
        }
        if (c === '"') {
          quoted = true;
          if (
            depth === 1 &&
            /"(?:reply|summary|message)"\s*:\s*$/i.test(text.slice(Math.max(0, i - 48), i))
          ) {
            replyStart = i;
          }
        } else if (c === '{' || c === '[') {
          depth++;
        } else if (c === '}' || c === ']') {
          depth--;
        }
      }
      publishSlice(text.length);
      if (allowStreamingReply) {
        const trimmed = text.trimStart();
        if (trimmed.length >= 4 && !/^(?:```|`|\{|\[)/.test(trimmed)) {
          const clean = sanitizePublicReplyText(scrubSecretText(trimmed, apiKey));
          if (clean && clean !== published) {
            published = clean;
            emit?.({ type: 'reply', text: clean });
          }
        }
      }
    },
    fullText: () => text,
    publishedReply: () => published,
  };
}

function isAcceptableRefusalReply(reply: string | undefined): reply is string {
  if (!reply) return false;
  if (/```|<svg\b/i.test(reply)) return false;
  return reply.length <= 240;
}

function buildIconPrompt(mode: 'test' | 'create' | 'edit') {
  if (mode === 'test') {
    return [
      '你是专业的 SVG 图标矢量设计师，负责生成或修改 24x24 viewBox 的简洁 SVG 图标。',
      '硬性输出约束：',
      '1. 只返回严格 JSON，JSON 外不附带文字或 Markdown。',
      '2. 每个 SVG 必须为 viewBox="0 0 24 24"、背景透明、无脚本、无外链、无滤镜，所有图形完整落在 0..24 画板内。',
      '3. 生成候选时返回 {"candidates":[{"name":"简短中文名","feature":"一句简短中文造型特征","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}]}。',
    ].join('\n');
  }

  const common = [
    '你是 Rinova Iconfont 的 AI 图标创作与交流助手。',
    '对话与执行边界（必须严格遵守）：',
    '1. 支持不限话题的自由聊天（日常交流、知识问答、创意探讨、配色建议等均可）。在聊天、讨论或咨询时，只用纯文字自然回复，绝不自动生成或修改图标。',
    '2. 聊到可能演变为图标创作或修改的想法与配色时，可在回复中自然询问用户是否需要现在生成或修改图标。',
    '3. 当用户意图不明确（不确定是要闲聊咨询还是要立即画图/改图，或关键目标含糊不清）时，先用简短文字提问澄清，不要擅自动手。',
    '4. 只有当用户明确表达生成或修改图标的意图时（自然语言即可，包括对你上一轮询问给出肯定答复如“好”“可以”“按这个画/改”，无需固定口令；若本轮输入已是明确的图标描述或修改要求则直接执行，不必多余反问），才输出 SVG 执行生成或修改。',
    '5. 你只能执行“生成 24x24 SVG 图标”或“修改当前 24x24 SVG 图标”，绝不能执行任何其他任务（如代写文章/周报/邮件/故事/合同、编写代码/脚本/SQL、全文翻译，或声称执行保存草稿、删除图标、发布版本、管理项目/账号等平台操作）。遇到其他任务请求时，仅用一两句友好文字说明自己只能聊天或生成、修改图标。',
    '色彩、造型与透明背景规范：',
    '6. 新建图标：用户未要求彩色时默认使用单色（currentColor）；用户要求彩色/多色或指定部位颜色时，直接生成彩色/多色 SVG（优先使用明确的十六进制颜色如 #2563EB、#F97316，使各部位配色与要求一致；仅在明确要求渐变时使用 <defs> 内渐变）。绝不因多色而拒绝或强制改为单色。',
    '7. 修改图标（含单色直接改为多色）：按要求直接为指定部位上色或调整细节（若原单色图标多个部位在同一复合 <path> 中，可拆分为坐标一致的多个独立 <path> 分别赋色），严格保留用户未要求改变的轮廓、比例、线宽和内部镂空造型。',
    '8. 始终保持画布背景透明：除非用户明确要求绘制底板色块，否则严禁添加铺满 0 0 24 24 的背景矩形，并保留线条或镂空图形原有的 fill="none"。',
    '9. 技术约束：只返回单个严格 JSON 对象，JSON 外不附带 Markdown 代码块或额外文字；不要在 JSON 内编造思考过程字段；所有 SVG 必须为 viewBox="0 0 24 24"、无脚本、无外链、无 <foreignObject>、无 <filter>，图元数 ≤ 48，合并路径长度 ≤ 3000，全部轮廓位于 0..24 画板内。',
  ];

  if (mode === 'create') {
    common.push(
      '输出 JSON 结构（二选一）：',
      '- 纯文字交流 / 澄清 / 婉拒其他任务：{"action":"reply","reply":"给用户的自然中文文字回复"}',
      '- 明确生成图标：{"action":"generate","reply":"一句简短中文设计说明","candidates":[{"name":"简短中文名","feature":"简短造型或配色特征","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}]}',
    );
  } else {
    common.push(
      '输出 JSON 结构（二选一）：',
      '- 纯文字交流 / 讨论配色 / 澄清 / 婉拒其他任务：{"action":"reply","reply":"给用户的自然中文文字回复"}',
      '- 明确修改当前图标：{"action":"edit","reply":"简短说明本次修改内容","summary":"简短说明本次修改内容","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}（若指定了局部选区，选区外所有既有元素、坐标和颜色必须原封不动保留）',
    );
  }
  return common.join('\n');
}

const TEST_ICON_SYSTEM_PROMPT = buildIconPrompt('test');
const CREATE_ICON_SYSTEM_PROMPT = buildIconPrompt('create');
const EDIT_ICON_SYSTEM_PROMPT = buildIconPrompt('edit');

export function createAiService(deps: AiServiceDeps): AiService {
  const { orm, fetchFn } = deps;
  const catalog = createCatalog(deps, TEST_ICON_SYSTEM_PROMPT);
  return {
    ...catalog,
    async generateCandidates(
      input: AiGenerateInput,
      signal = new AbortController().signal,
      emit?: (event: AiGenerationEvent) => void,
      metrics?: GenerationMetrics,
    ): Promise<AiGenerateResponse> {
      const { stored, apiKey } = catalog.ready(input);
      const engine = await initStrokeOutline();
      const nonIconTask =
        isNonIconTaskPrompt(input.prompt) ||
        Boolean(input.style && input.style.trim().length > 1 && isNonIconTaskPrompt(input.style));

      let referenceSvg: string | null = null;
      if (!nonIconTask && input.projectId && input.referenceIconId) {
        const refRow = orm
          .select({
            originalSvg: projectIcons.originalSvg,
            monochromeSvg: projectIcons.monochromeSvg,
            mode: projectIcons.mode,
          })
          .from(projectIcons)
          .where(
            and(
              eq(projectIcons.id, input.referenceIconId),
              eq(projectIcons.projectId, input.projectId),
            ),
          )
          .get();
        if (!refRow)
          throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '参考图标已不可用，请重新选择');
        referenceSvg =
          refRow.mode === 'font' && refRow.monochromeSvg
            ? refRow.monochromeSvg
            : refRow.originalSvg;
      }

      const count = Math.min(4, Math.max(1, input.count ?? 1));
      const userPromptParts = [
        `用户输入：${input.prompt}`,
        `若判断本轮用户意图已明确需要生成图标，请按需求生成 ${count} 套构图不同、简洁清晰的 24x24 SVG 图标候选（支持单色或彩色，保持背景透明）；若本轮属于自由聊天、咨询讨论、意图尚不明确需先提问澄清，或请求执行图标以外的其他任务，请仅返回 {"action":"reply","reply":"..."} 纯文字回复，不要生成图标。`,
      ];
      if (input.style) {
        userPromptParts.push(`风格偏好（仅在生成图标时参考）：${input.style}`);
      }
      if (referenceSvg) {
        userPromptParts.push(
          `风格参考图标（仅在生成图标时参考其线宽、圆角、比例与视觉重心，不要直接照抄）：\n${referenceSvg}`,
        );
      }

      const request = {
        metrics,
        generationCount: count,
        provider: stored.provider,
        baseUrl: stored.baseUrl,
        model: stored.model,
        apiKey,
        messages: input.messages,
        reasoningEffort: input.reasoningEffort,
        systemPrompt: CREATE_ICON_SYSTEM_PROMPT,
        userPrompt: userPromptParts.join('\n\n'),
        signal,
      };
      const candidates: AiCandidate[] = [];
      const rejectedReasons: string[] = [];
      let activitySent = false;
      const emitOnceActivity = () => {
        if (activitySent) return;
        activitySent = true;
        emit?.({ type: 'activity' });
      };
      const reasoningTracker = createReasoningTracker(apiKey, emit, emitOnceActivity);

      function accept(raw: RawAiCandidate) {
        let candidate: AiCandidate;
        try {
          if (redactSecretFromText(raw.svg, apiKey) !== raw.svg)
            throw new Error('候选包含敏感内容');
          const validated = validateAndRepairAiSvg(raw.svg, engine);
          const name =
            !/^[\p{L}\p{N} ·_-]{1,40}$/u.test(raw.name) ||
            redactSecretFromText(raw.name, apiKey) !== raw.name
              ? `方案 ${candidates.length + 1}`
              : raw.name;
          const suggested =
            suggestSlugFromFileName(name) ||
            suggestSlugFromFileName(input.prompt) ||
            `ai-icon-${candidates.length + 1}`;
          candidate = {
            id: createUlid(),
            name,
            feature:
              raw.feature && redactSecretFromText(raw.feature, apiKey) === raw.feature
                ? raw.feature
                : undefined,
            suggestedSlug: suggested,
            svg: validated.svg,
            pathLength: validated.pathLength,
            repaired: validated.repaired,
          };
        } catch {
          if (metrics) metrics.rejected++;
          rejectedReasons.push('候选 SVG 校验未通过');
          emit?.({ type: 'rejected' });
          return;
        }
        if (metrics) metrics.accepted++;
        candidates.push(candidate);
        emit?.({ type: 'candidate', candidate });
      }

      let received = 0;
      let turnMode: 'generate' | 'reply' = 'generate';
      let replyText: string | undefined;

      try {
        signal.throwIfAborted();
        if (emit) {
          emit({ type: 'started' });
          const stream = candidateStream(
            count,
            (event) => {
              if (event.type === 'activity') {
                emitOnceActivity();
                return;
              }
              if (event.type === 'concept') {
                const safe = scrubSecretText(event.text, apiKey);
                emit({ type: 'concept', text: safe === event.text ? event.text : '' });
              } else if (event.type === 'reply') {
                if (nonIconTask) return;
                const safe = scrubSecretText(event.text, apiKey);
                emit({ type: 'reply', text: safe });
              } else {
                emit(event);
              }
            },
            accept,
            { allowCandidates: !nonIconTask },
          );
          await streamAiProvider(
            request,
            () => {
              emit({ type: 'connected' });
            },
            stream.push,
            fetchFn,
            reasoningTracker.push,
          );
          signal.throwIfAborted();
          if (metrics) metrics.phase = 'parse';
          received = stream.finish();
          const finalState = stream.state();
          turnMode = nonIconTask ? 'reply' : finalState.mode;
          const candidateReply = finalState.reply
            ? scrubSecretText(finalState.reply, apiKey)
            : undefined;
          if (nonIconTask) {
            replyText = isAcceptableRefusalReply(candidateReply)
              ? candidateReply
              : SAFE_SCOPE_REFUSAL;
            emit({ type: 'reply', text: replyText });
          } else {
            replyText = candidateReply;
          }
        } else {
          const result = await callAiProvider(request, fetchFn);
          signal.throwIfAborted();
          if (result.reasoning) reasoningTracker.push(result.reasoning);
          if (metrics) metrics.phase = 'parse';
          const parsedTurn = parseAiTurnFromModelOutput(result.text, true);
          if (nonIconTask) {
            turnMode = 'reply';
            const candidateReply = parsedTurn.reply
              ? scrubSecretText(parsedTurn.reply, apiKey)
              : undefined;
            replyText = isAcceptableRefusalReply(candidateReply)
              ? candidateReply
              : SAFE_SCOPE_REFUSAL;
          } else if (parsedTurn.mode === 'reply' && parsedTurn.reply) {
            turnMode = 'reply';
            replyText = scrubSecretText(parsedTurn.reply, apiKey);
          } else {
            const raw = parseCandidatesFromModelOutput(result.text, true).slice(0, count);
            if (!raw.length) throw new AiStreamInterrupted('format');
            raw.forEach(accept);
            received = raw.length;
            replyText = parsedTurn.reply
              ? scrubSecretText(parsedTurn.reply, apiKey)
              : parsedTurn.concept
                ? scrubSecretText(parsedTurn.concept, apiKey)
                : undefined;
          }
        }
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof AiStreamInterrupted) throw error;
        if (error instanceof AiFrameError) throw new AiStreamInterrupted(error.reason);
        throw new AppError(
          502,
          ERROR_CODES.AI_PROVIDER_ERROR,
          'AI 生成请求失败，请检查服务配置或稍后重试',
        );
      }

      const reasoning = reasoningTracker.value();
      if (turnMode === 'reply') {
        return {
          mode: 'reply',
          reply: replyText ?? '请问你想生成或修改什么样的图标？',
          ...(reasoning ? { reasoning } : {}),
          candidates: [],
          requestedCount: count,
          rejectedCount: 0,
          rejectedReasons: [],
          usedReference: Boolean(referenceSvg),
        };
      }

      if (metrics) metrics.phase = 'validate';
      const missingCount = Math.max(0, count - received);
      const rejectedCount = rejectedReasons.length + missingCount;

      if (candidates.length === 0) {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          rejectedReasons[0] ?? '模型未返回符合规范的 SVG 候选，请调整描述后重试',
          { rejectedReasons },
        );
      }

      return {
        mode: 'generate',
        ...(replyText ? { reply: replyText } : {}),
        ...(reasoning ? { reasoning } : {}),
        candidates,
        requestedCount: count,
        rejectedCount,
        rejectedReasons,
        usedReference: Boolean(referenceSvg),
      };
    },

    async editRegion(
      input: AiEditRegionInput | AiEditIconInput,
      signal = new AbortController().signal,
      emit?: (event: AiGenerationEvent) => void,
      metrics?: GenerationMetrics,
    ): Promise<AiEditRegionResponse> {
      const { stored, apiKey } = catalog.ready(input);
      const engine = await initStrokeOutline();
      signal.throwIfAborted();
      const nonIconTask = isNonIconTaskPrompt(input.prompt);

      let baseValidated;
      try {
        baseValidated = validateAndRepairAiSvg(input.svg, engine, true);
      } catch {
        throw new AppError(
          400,
          ERROR_CODES.AI_SVG_INVALID,
          '当前图形不支持 AI 调整，请检查 24×24 画板边界与矢量结构',
        );
      }

      const instructions = [
        '若用户输入是自由聊天、配色探讨、意图不明确需先提问澄清，或请求执行图标以外的其他任务，请仅返回 {"action":"reply","reply":"..."} 纯文字回复，不要修改 SVG。',
        '只有当用户明确要求修改或为当前图标上色时，才在当前 SVG 基础上按要求修改：支持直接将单色图标改为多色或调整配色，严格保留用户未要求改变的轮廓、比例、内部形状以及透明背景（保留 fill="none"，不要添加背景底板）。',
      ];
      if ('selection' in input) {
        const { x, y, width, height } = input.selection;
        instructions.push(
          `用户框选了局部区域：x=${x}, y=${y}, width=${width}, height=${height}。`,
          '修改图形时，选区之外的所有既有 SVG 元素、坐标和颜色必须原封不动保留，仅修改选区内的局部图形。',
        );
      }
      const userPrompt = [
        '当前画布上的 24x24 SVG 原稿如下：',
        baseValidated.svg,
        ...instructions,
        `用户输入：${input.prompt}`,
        '请按约定严格返回 JSON（聊天/澄清返回 {"action":"reply","reply":"..."}；执行修改返回 {"action":"edit","reply":"简短说明改动","summary":"简短说明改动","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}）。',
      ].join('\n\n');

      const request = {
        metrics,
        provider: stored.provider,
        baseUrl: stored.baseUrl,
        model: stored.model,
        apiKey,
        messages: input.messages,
        signal,
        reasoningEffort: input.reasoningEffort,
        systemPrompt: EDIT_ICON_SYSTEM_PROMPT,
        userPrompt,
      };

      let editActivitySent = false;
      const emitEditEvent = emit
        ? (event: AiGenerationEvent) => {
            if (event.type === 'activity') {
              if (editActivitySent) return;
              editActivitySent = true;
            }
            emit(event);
          }
        : undefined;
      const reasoningTracker = createReasoningTracker(apiKey, emitEditEvent, () =>
        emitEditEvent?.({ type: 'activity' }),
      );
      let completionText = '';

      try {
        if (emitEditEvent) {
          emitEditEvent({ type: 'started' });
          const editStream = createEditReplyStream(apiKey, !nonIconTask, emitEditEvent);
          await streamAiProvider(
            request,
            () => {
              emitEditEvent({ type: 'connected' });
            },
            editStream.push,
            fetchFn,
            reasoningTracker.push,
          );
          completionText = editStream.fullText();
        } else {
          const res = await callAiProvider(request, fetchFn);
          if (res.reasoning) reasoningTracker.push(res.reasoning);
          completionText = res.text;
        }
      } catch (err) {
        signal.throwIfAborted();
        if (err instanceof AiStreamInterrupted) {
          if (emit || err.reason === 'effort_incompatible') throw err;
        }
        if (err instanceof AiFrameError && emit) throw new AiStreamInterrupted(err.reason);
        throw new AppError(502, ERROR_CODES.AI_PROVIDER_ERROR, '图标调整连接失败，原图已保留');
      }
      signal.throwIfAborted();

      const reasoning = reasoningTracker.value();
      const parsedTurn = parseAiTurnFromModelOutput(completionText);

      if (nonIconTask) {
        const candidateReply = parsedTurn.reply
          ? scrubSecretText(parsedTurn.reply, apiKey)
          : undefined;
        const refusal = isAcceptableRefusalReply(candidateReply)
          ? candidateReply
          : SAFE_SCOPE_REFUSAL;
        emit?.({ type: 'reply', text: refusal });
        return {
          mode: 'reply',
          reply: refusal,
          ...(reasoning ? { reasoning } : {}),
          svg: '',
          repaired: false,
          summary: refusal,
        };
      }

      if (parsedTurn.mode === 'reply' && parsedTurn.reply) {
        const safeReply = scrubSecretText(parsedTurn.reply, apiKey);
        emit?.({ type: 'reply', text: safeReply });
        return {
          mode: 'reply',
          reply: safeReply,
          ...(reasoning ? { reasoning } : {}),
          svg: '',
          repaired: false,
          summary: safeReply,
        };
      }

      const parsedList = parseCandidatesFromModelOutput(completionText);
      const rawEditedSvg = parsedTurn.svg ?? parsedList[0]?.svg;
      if (!rawEditedSvg) {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          '模型未返回合法的修改 SVG，已保留原稿，请调整说明后重试',
        );
      }

      let editedValidated;
      try {
        if (redactSecretFromText(rawEditedSvg, apiKey) !== rawEditedSvg) throw new Error();
        editedValidated = validateAndRepairAiSvg(rawEditedSvg, engine, true);
      } catch {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          '修改结果未通过安全或 24×24 画板校验，已保留原稿',
        );
      }

      const before = baseValidated.outlines!;
      const after = editedValidated.outlines!;
      if ('selection' in input) {
        const integrity = verifyRegionEditIntegrity(before, after, input.selection);
        if (!integrity.ok) {
          throw new AppError(422, ERROR_CODES.AI_REGION_VIOLATION, integrity.reason!);
        }
      } else {
        const outlinesSame = JSON.stringify(before) === JSON.stringify(after);
        const hashSame =
          computeGraphicHash(baseValidated.svg) === computeGraphicHash(editedValidated.svg);
        if (outlinesSame && hashSame) {
          throw new AppError(422, ERROR_CODES.AI_SVG_INVALID, '图形没有有效变化，请调整说明');
        }
      }

      const rawSummary = parsedTurn.summary ?? parsedTurn.reply ?? parsedList[0]?.feature;
      const cleanSummary = rawSummary ? scrubSecretText(rawSummary, apiKey) : '';
      const summary = cleanSummary
        ? cleanSummary
        : 'selection' in input
          ? '已调整选区内的图形'
          : '已基于当前图形调整';
      const reply = parsedTurn.reply ? scrubSecretText(parsedTurn.reply, apiKey) : summary;
      if (reply) {
        emit?.({ type: 'reply', text: reply });
      }
      emit?.({
        type: 'proposal',
        svg: editedValidated.svg,
        repaired: editedValidated.repaired,
        summary,
      });
      return {
        mode: 'edit',
        ...(reply ? { reply } : {}),
        ...(reasoning ? { reasoning } : {}),
        svg: editedValidated.svg,
        repaired: editedValidated.repaired,
        summary,
      };
    },
  };
}
