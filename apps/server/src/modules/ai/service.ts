import { discussionOptions, publicReply } from './public-reply.js';
import {
  ERROR_CODES,
  asksIconCount,
  isCountRange,
  countAnswer,
  creationIntent,
  editIntent,
  isDiscussion,
  quantityQuestion,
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
  type ParsedAiTurn,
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
      if (apiKey) {
        for (let n = Math.min(raw.length, apiKey.length - 1); n > 0; n--) {
          if (raw.endsWith(apiKey.slice(0, n))) return;
        }
      }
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

function isAcceptableRefusalReply(reply: string | undefined): reply is string {
  if (!reply) return false;
  if (/```|<svg\b/i.test(reply)) return false;
  return reply.length <= 240;
}

// Ollama 请求固定使用 format: json，其他协议的普通对话无需把自然语言转成 JSON 字符串。
function chatFormat(json: boolean) {
  return json
    ? '仅返回 {"action":"reply","reply":"非空的自然中文回复"}，字符串中的换行和双引号须转义'
    : '直接返回给用户的纯文字正文，不要包装成 JSON，不要附加代码块或思考过程';
}

function buildIconPrompt(mode: 'test' | 'create' | 'edit', json = false) {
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
    '给建议时先给简短结论，再用简洁段落或列表解释。已采纳的方案和附加限制沿用上下文，明确数量后直接执行，不重复确认细节。生成时在 reply 中简述采用的方案，便于用户继续修改。',
    '对话与执行边界（必须严格遵守）：',
    '1. 支持不限话题的自由聊天（日常交流、知识问答、创意探讨、配色建议等均可）。在聊天、讨论或咨询时，只用纯文字自然回复，绝不自动生成或修改图标。',
    '2. 聊到可能演变为图标创作或修改的想法与配色时，可在回复中自然询问用户是否需要现在生成或修改图标。',
    '3. 当用户意图不明确（不确定是要闲聊咨询还是要立即画图/改图，或关键目标含糊不清）时，先用简短文字提问澄清，不要擅自动手。',
    '4. 只有当用户明确表达生成或修改图标的意图时（自然语言即可，包括对你上一轮询问给出肯定答复如“好”“可以”“按这个画/改”，无需固定口令；若本轮输入已是明确的图标描述或修改要求则直接执行，不必多余反问），才输出 SVG 执行生成或修改。',
    '5. 你只能执行“生成 24x24 SVG 图标”或“修改当前 24x24 SVG 图标”，绝不能执行任何其他任务（如代写文章/周报/邮件/故事/合同、编写代码/脚本/SQL、全文翻译，或声称执行保存草稿、删除图标、发布版本、管理项目/账号等平台操作）。遇到其他任务请求时，仅用一两句友好文字说明自己只能聊天或生成、修改图标。',
    '仅在需要用户选择配色、风格等方向时返回 {"action":"reply","reply":"具体问题","options":["选项一","选项二"]}，提供 2 至 6 个简短选项。普通聊天不要附带选项。',
    '色彩、造型与透明背景规范：',
    '6. 新建图标：用户未要求彩色时默认使用单色（currentColor）；用户要求彩色/多色或指定部位颜色时，直接生成彩色/多色 SVG（优先使用明确的十六进制颜色如 #2563EB、#F97316，使各部位配色与要求一致；仅在明确要求渐变时使用 <defs> 内渐变）。绝不因多色而拒绝或强制改为单色。',
    '7. 修改图标（含单色直接改为多色）：按要求直接为指定部位上色或调整细节（若原单色图标多个部位在同一复合 <path> 中，可拆分为坐标一致的多个独立 <path> 分别赋色），严格保留用户未要求改变的轮廓、比例、线宽和内部镂空造型。',
    '8. 始终保持画布背景透明：除非用户明确要求绘制底板色块，否则严禁添加铺满 0 0 24 24 的背景矩形，并保留线条或镂空图形原有的 fill="none"。',
    '9. 技术约束：生成或修改图标时只返回单个严格 JSON 对象，JSON 外不附带 Markdown 代码块或额外文字；不要在 JSON 内编造思考过程字段；所有 SVG 必须为 viewBox="0 0 24 24"、无脚本、无外链、无 <foreignObject>、无 <filter>，图元数 ≤ 48，合并路径长度 ≤ 3000，全部轮廓位于 0..24 画板内。',
  ];

  if (mode === 'create') {
    common.push(
      '输出格式（二选一）：',
      `- 纯文字交流 / 澄清 / 婉拒其他任务：${chatFormat(json)}。`,
      '- 明确生成图标：{"action":"generate","reply":"一句简短中文设计说明","candidates":[{"name":"简短中文名","feature":"简短造型或配色特征","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}]}',
    );
  } else {
    common.push(
      '输出格式（二选一）：',
      `- 纯文字交流 / 讨论配色 / 澄清 / 婉拒其他任务：${chatFormat(json)}。`,
      '- 明确修改当前图标：{"action":"edit","reply":"简短说明本次修改内容","summary":"简短说明本次修改内容","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}（若指定了局部选区，选区外所有既有元素、坐标和颜色必须原封不动保留）',
    );
  }
  return common.join('\n');
}

const TEST_ICON_SYSTEM_PROMPT = buildIconPrompt('test');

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

      const intent = creationIntent(input.prompt, input.messages);
      const answer = input.answer ? countAnswer(input.answer) : undefined;
      const range = Boolean(input.answer && isCountRange(input.answer));
      const target = nonIconTask || input.chatOnly || isDiscussion(input.prompt) ? undefined :
        answer ?? intent?.count ?? input.count;
      if (!nonIconTask && !input.chatOnly && !isDiscussion(input.prompt) &&
          (range || ((intent || answer != null) && (!target || target < 1 || target > 4)))) {
        const question = quantityQuestion(target != null, range || target === 0);
        emit?.({ type: 'started' });
        emit?.({ type: 'reply', text: question.reply });
        emit?.({ type: 'decision', decision: question.decision });
        return { ...question, mode: 'reply', candidates: [], requestedCount: 0, rejectedCount: 0,
          rejectedReasons: [], usedReference: Boolean(referenceSvg) };
      }
      const seen = new Set<string>();
      const retained = input.retained ?? [];
      try {
        for (const svg of retained) seen.add(computeGraphicHash(validateAndRepairAiSvg(svg, engine).svg));
        if (seen.size !== retained.length || (retained.length && retained.length >= (target ?? 0))) throw new Error();
      } catch {
        throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '已保留的候选不符合本轮要求');
      }
      const count = (target ?? 0) - retained.length;
      if (metrics) {
        metrics.requested = count;
        metrics.retained = retained.length;
      }
      const userPromptParts = [
        `用户输入：${input.prompt}`,
        count
          ? `用户已确定本轮共 ${target} 枚。本次只生成 ${count} 枚构图不同的 24x24 SVG 图标候选。数量以本条确认为准，勿再询问。`
          : '本次只允许聊天或澄清，禁止输出图形。若用户明确要求画图但数量不明，返回 {"action":"ask_count","reply":"想生成几枚图标？"}。普通交流不问数量。',
      ];
      if (retained.length) userPromptParts.push('这些方案已经完成，仅补缺，不要重复：', ...retained);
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
        task: count ? 'generate' as const : 'chat' as const,
        provider: stored.provider,
        baseUrl: stored.baseUrl,
        model: stored.model,
        apiKey,
        messages: input.messages,
        reasoningEffort: input.reasoningEffort,
        systemPrompt: buildIconPrompt('create', stored.provider === 'ollama'),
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
          const hash = computeGraphicHash(validated.svg);
          if (seen.has(hash)) throw new Error('候选重复');
          if (!raw.name.trim() || !/<\/svg\s*>$/i.test(raw.svg)) throw new Error('候选不完整');
          seen.add(hash);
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
          return false;
        }
        if (metrics) metrics.accepted++;
        candidates.push(candidate);
        emit?.({ type: 'candidate', candidate });
        return true;
      }

      const preview = publicReply(apiKey, !count && !nonIconTask ? emit : undefined);
      let rawText = '';
      let turn: ParsedAiTurn | undefined;

      try {
        signal.throwIfAborted();
        if (emit) {
          emit({ type: 'started', target: target ?? 0 });
          const stream = candidateStream(
            count,
            (event) => {
              if (event.type === 'activity') {
                emitOnceActivity();
                return;
              }
              if (event.type === 'concept') {
                if (!count) return;
                const safe = scrubSecretText(event.text, apiKey);
                emit({ type: 'concept', text: safe === event.text ? event.text : '' });
              } else {
                emit(event);
              }
            },
            accept,
            { allowCandidates: count > 0 },
          );
          await streamAiProvider(
            request,
            () => {
              emit({ type: 'connected' });
            },
            delta => {
              stream.push(delta);
              if (!count) {
                rawText += delta;
                preview.push(delta);
              }
            },
            fetchFn,
            reasoningTracker.push,
          );
          signal.throwIfAborted();
          if (metrics) metrics.phase = 'parse';
          stream.finish();
          turn = stream.state();
        } else {
          const result = await callAiProvider(request, fetchFn);
          signal.throwIfAborted();
          if (result.reasoning) reasoningTracker.push(result.reasoning);
          if (metrics) metrics.phase = 'parse';
          rawText = result.text;
          turn = parseAiTurnFromModelOutput(result.text);
          if (!nonIconTask && turn && turn.mode !== 'reply') {
            for (const raw of turn.candidates) {
              if (candidates.length === count) break;
              accept(raw);
            }
          }
        }
        if (!turn) throw new AiStreamInterrupted('format');
      } catch (error) {
        if (error instanceof AiFrameError || (error instanceof AiStreamInterrupted &&
            ['output_limit', 'interrupted'].includes(error.reason))) preview.interrupted();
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
      const finalReply = turn.reply ?? (!emit && turn.mode === 'generate' ? turn.concept : undefined);
      const replyText = finalReply ? scrubSecretText(finalReply, apiKey) : undefined;
      if (!count && !nonIconTask && turn.mode !== 'reply') throw new AiStreamInterrupted('format');
      if (count && turn.mode === 'reply') throw new AiStreamInterrupted('incomplete');
      if (nonIconTask || turn.mode === 'reply') {
        const reply = nonIconTask && (turn.mode !== 'reply' || !isAcceptableRefusalReply(replyText))
          ? SAFE_SCOPE_REFUSAL
          : replyText;
        if (!reply) throw new AiStreamInterrupted('format');
        const decision = !nonIconTask && !input.chatOnly && !isDiscussion(input.prompt) &&
          (turn.askCount || (asksIconCount(reply) && input.messages?.at(-1)?.role === 'assistant' &&
            /^(?:好[的吧]?|就这样吧?|开始吧?|照这个|按这个|就这个吧?|那就|可以|行)[，,。！!\s]*(?:来吧|做吧|出图吧)?[。！!]*$/.test(input.prompt)))
          ? quantityQuestion(false).decision : discussionOptions(rawText, apiKey);
        emit?.({ type: 'reply', text: reply });
        if (decision) emit?.({ type: 'decision', decision });
        return {
          decision,
          mode: 'reply',
          reply,
          ...(reasoning ? { reasoning } : {}),
          candidates: [],
          requestedCount: count,
          rejectedCount: 0,
          rejectedReasons: [],
          usedReference: Boolean(referenceSvg),
        };
      }

      if (metrics) metrics.phase = 'validate';
      const missingCount = count - candidates.length;
      const rejectedCount = rejectedReasons.length;

      if (candidates.length === 0) {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          rejectedReasons[0] ?? '模型未返回符合规范的 SVG 候选，请调整描述后重试',
          { rejectedReasons },
        );
      }

      if (replyText) emit?.({ type: 'reply', text: replyText });
      return {
        mode: 'generate',
        missingCount,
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

      const chatOnly = input.chatOnly || nonIconTask || !editIntent(input.prompt, input.messages);
      const instructions = [
        `若用户输入是自由聊天、配色探讨、意图不明确需先提问澄清，或请求执行图标以外的其他任务，请${chatFormat(stored.provider === 'ollama')}，不要修改 SVG。`,
        '只有当用户明确要求修改或为当前图标上色时，才在当前 SVG 基础上按要求修改：支持直接将单色图标改为多色或调整配色，严格保留用户未要求改变的轮廓、比例、内部形状以及透明背景（保留 fill="none"，不要添加背景底板）。',
      ];
      if ('selection' in input) {
        const { x, y, width, height } = input.selection;
        instructions.push(
          `用户框选了局部区域：x=${x}, y=${y}, width=${width}, height=${height}。`,
          '修改图形时，选区之外的所有既有 SVG 元素、坐标和颜色必须原封不动保留，仅修改选区内的局部图形。',
        );
      }
      if (chatOnly) instructions.push('当前仅讨论，禁止修改图形、返回 SVG 或执行操作。');
      const userPrompt = [
        '当前画布上的 24x24 SVG 原稿如下：',
        baseValidated.svg,
        ...instructions,
        `用户输入：${input.prompt}`,
        '执行修改时严格返回 JSON 对象 {"action":"edit","reply":"简短说明改动","summary":"简短说明改动","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}。',
      ].join('\n\n');

      const request = {
        metrics,
        generationCount: 1,
        task: chatOnly ? 'chat' as const : 'edit' as const,
        provider: stored.provider,
        baseUrl: stored.baseUrl,
        model: stored.model,
        apiKey,
        messages: input.messages,
        signal,
        reasoningEffort: input.reasoningEffort,
        systemPrompt: buildIconPrompt('edit', stored.provider === 'ollama'),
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
      const preview = publicReply(apiKey, chatOnly && !nonIconTask ? emit : undefined);
      let completionText = '';

      try {
        if (emitEditEvent) {
          emitEditEvent({ type: 'started' });
          await streamAiProvider(
            request,
            () => {
              emitEditEvent({ type: 'connected' });
            },
            (delta) => {
              emitEditEvent({ type: 'activity' });
              if (completionText.length + delta.length > 524288) throw new AiStreamInterrupted('format');
              completionText += delta;
              preview.push(delta);
            },
            fetchFn,
            reasoningTracker.push,
          );
        } else {
          const res = await callAiProvider(request, fetchFn);
          if (res.reasoning) reasoningTracker.push(res.reasoning);
          completionText = res.text;
        }
      } catch (err) {
        if (err instanceof AiFrameError || (err instanceof AiStreamInterrupted &&
            ['output_limit', 'interrupted'].includes(err.reason))) preview.interrupted();
        signal.throwIfAborted();
        if (err instanceof AiStreamInterrupted) throw err;
        if (err instanceof AiFrameError && emit) throw new AiStreamInterrupted(err.reason);
        throw new AppError(502, ERROR_CODES.AI_PROVIDER_ERROR, '图标调整连接失败，原图已保留');
      }
      signal.throwIfAborted();

      const reasoning = reasoningTracker.value();
      const parsedTurn = parseAiTurnFromModelOutput(completionText, 'edit');
      if (!parsedTurn) throw new AiStreamInterrupted('format');

      if (nonIconTask) {
        const candidateReply = parsedTurn.mode === 'reply' && parsedTurn.reply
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

      if (!chatOnly && parsedTurn.mode === 'reply') {
        throw new AppError(422, ERROR_CODES.AI_SVG_INVALID, '未收到完整修改，原稿已保留');
      }
      if (parsedTurn.mode === 'reply' && parsedTurn.reply) {
        const safeReply = scrubSecretText(parsedTurn.reply, apiKey);
        emit?.({ type: 'reply', text: safeReply });
        const decision = discussionOptions(completionText, apiKey);
        if (decision) emit?.({ type: 'decision', decision });
        return {
          mode: 'reply',
          reply: safeReply,
          ...(reasoning ? { reasoning } : {}),
          svg: '',
          repaired: false,
          summary: safeReply,
        };
      }

      if (chatOnly || parsedTurn.mode !== 'edit') throw new AiStreamInterrupted('format');
      const parsedList = parsedTurn.candidates;
      const rawEditedSvg = parsedTurn.svg ?? parsedList[0]?.svg;
      if (!rawEditedSvg || !/<\/svg\s*>$/i.test(rawEditedSvg)) {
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
