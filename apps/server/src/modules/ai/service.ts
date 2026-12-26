import { actionPrompt, resolveAction } from './model-action.js';
import {
  ERROR_CODES,
  replacementQuestion,
  type AiDecision,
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
  parseAiTurnFromModelOutput,
  type ParsedAiTurn,
  validateAndRepairAiSvg,
  verifyRegionEditIntegrity,
} from './validator.js';

import { createCatalog } from './catalog.js';
import { computeGraphicHash, initStrokeOutline } from '@rinova/svg-engine';

// 对话、编辑、生成和补缺共用公开历史，避免裸 Markdown 被当作上游输出范例。
function modelHistory(messages: AiGenerateInput['messages']) {
  return messages?.map(m => m.role === 'assistant'
    ? { ...m, content: JSON.stringify({ action: 'reply', reply: m.content }) } : m);
}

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
) {
  let raw = '';
  let lastPublished = '';
  return {
    push(delta: string) {
      if (!delta) return;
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
    '色彩、造型与透明背景规范：',
    '1. 新建图标：用户未要求彩色时默认使用单色（currentColor）；用户要求彩色/多色或指定部位颜色时，直接生成彩色/多色 SVG（优先使用明确的十六进制颜色如 #2563EB、#F97316，使各部位配色与要求一致；仅在明确要求渐变时使用 <defs> 内渐变）。绝不因多色而拒绝或强制改为单色。',
    '2. 修改图标（含单色直接改为多色）：按要求直接为指定部位上色或调整细节（若原单色图标多个部位在同一复合 <path> 中，可拆分为坐标一致的多个独立 <path> 分别赋色），严格保留用户未要求改变的轮廓、比例、线宽和内部镂空造型。',
    '3. 始终保持画布背景透明：除非用户明确要求绘制底板色块，否则严禁添加铺满 0 0 24 24 的背景矩形，并保留线条或镂空图形原有的 fill="none"。',
    '4. 技术约束：生成或修改图标时只返回单个严格 JSON 对象，JSON 外不附带 Markdown 代码块或额外文字；不要在 JSON 内编造思考过程字段；所有 SVG 必须为 viewBox="0 0 24 24"、无脚本、无外链、无 <foreignObject>、无 <filter>，图元数 ≤ 48，合并路径长度 ≤ 3000，全部轮廓位于 0..24 画板内。',
  ];

  if (mode === 'create') {
    common.push(
      '当前任务已经明确，仅按已确认数量生成图标，遵循用户的全部设计限制。禁止执行其他任务。',
      '历史中的 reply 只作设计参考。只输出下方格式，勿添加数量判断、说明段落或额外字段。SVG 内的属性使用单引号，避免 JSON 转义错误。',
      `{"action":"generate","reply":"一句简短中文设计说明","candidates":[{"name":"简短中文名","feature":"简短造型或配色特征","svg":"<svg viewBox=\'0 0 24 24\' ...>...</svg>"}]}`,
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
      signal.throwIfAborted();
      let referenceSvg: string | null = null;
      if (input.projectId && input.referenceIconId) {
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

      const context = {
        metrics, signal, apiKey,
        provider: stored.provider,
        baseUrl: stored.baseUrl,
        model: stored.model,
        messages: modelHistory(input.messages),
        reasoningEffort: input.reasoningEffort,
      };
      const userPromptParts = input.answer
        ? ['待确认原要求：' + input.prompt, '当前答复：' + input.answer]
        : ['用户输入：' + input.prompt];
      if (input.style) userPromptParts.push('风格偏好（仅在生成图标时参考）：' + input.style);
      if (referenceSvg) userPromptParts.push('风格参考图标（仅参考线宽、圆角、比例与视觉重心）：\n' + referenceSvg);
      const reasoningTracker = createReasoningTracker(apiKey, emit);
      function respond({ reply, decision }: { reply: string; decision?: AiDecision }): AiGenerateResponse {
        emit?.({ type: 'reply', text: reply });
        if (decision) emit?.({ type: 'decision', decision });
        return { mode: 'reply', reply, decision, reasoning: reasoningTracker.value(), candidates: [],
          requestedCount: 0, rejectedCount: 0, rejectedReasons: [], usedReference: Boolean(referenceSvg) };
      }

      let target: number;
      if (input.command) {
        if (!input.count || !Number.isInteger(input.count) || input.count < 1 || input.count > 4 || input.chatOnly) {
          throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '确认数量无效');
        }
        target = input.count;
      } else {
        const action = await resolveAction({
          ...context, task: 'chat', systemPrompt: actionPrompt(false, input.chatOnly, stored.provider === 'ollama'),
          userPrompt: userPromptParts.join('\n\n'),
        }, input.chatOnly ? 'discussion' : 'create', fetchFn, emit, reasoningTracker.push, input.answer ?? input.prompt, input.answer !== undefined);
        metrics?.report?.('decision');
        if (action.action === 'reply') return respond(action);
        if (action.action !== 'generate') throw new AiStreamInterrupted('format');
        target = action.count;
      }
      if (input.replacePending) {
        if (input.command) emit?.({ type: 'started', target: 0 });
        return respond(replacementQuestion(target));
      }

      signal.throwIfAborted();
      const engine = await initStrokeOutline();
      const seen = new Set<string>();
      const retained = input.retained ?? [];
      try {
        for (const svg of retained) seen.add(computeGraphicHash(validateAndRepairAiSvg(svg, engine).svg));
        if (seen.size !== retained.length || (retained.length && retained.length >= target)) throw new Error();
      } catch {
        throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '已保留的候选不符合本轮要求');
      }
      const count = target - retained.length;
      if (metrics) metrics.retained = retained.length;
      userPromptParts.push(
        '用户已确定本轮共 ' + target + ' 枚。本次只生成 ' + count + ' 枚构图不同的 24x24 SVG 图标候选。数量以本条确认为准，勿再询问。',
      );
      if (retained.length) userPromptParts.push('这些方案已经完成，仅补缺，不要重复：', ...retained);
      const request = {
        ...context, task: 'generate' as const, generationCount: count,
        onRequest() {
          if (metrics) metrics.requested = count;
          emit?.({ type: 'started', target });
        },
        systemPrompt: buildIconPrompt('create'),
        userPrompt: userPromptParts.join('\n\n'),
      };
      const candidates: AiCandidate[] = [];
      const rejectedReasons: string[] = [];
      function accept(raw: RawAiCandidate) {
        let candidate: AiCandidate;
        let failure: GenerationMetrics['issue'] = 'svg_check';
        try {
          if (redactSecretFromText(raw.svg, apiKey) !== raw.svg)
            throw new Error('候选包含敏感内容');
          const validated = validateAndRepairAiSvg(raw.svg, engine);
          const hash = computeGraphicHash(validated.svg);
          if (seen.has(hash)) {
            failure = 'candidate_duplicate';
            throw new Error('候选重复');
          }
          failure = 'candidate_shape';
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
          if (metrics) {
            metrics.issue = failure;
            metrics.field = failure === 'candidate_shape' && !raw.name.trim() ? 'name' : 'svg';
            metrics.index = metrics.accepted + metrics.rejected;
            metrics.rejected++;
          }
          rejectedReasons.push('候选 SVG 校验未通过');
          emit?.({ type: 'rejected' });
          return false;
        }
        if (metrics) metrics.accepted++;
        candidates.push(candidate);
        emit?.({ type: 'candidate', candidate });
        return true;
      }

      let turn: ParsedAiTurn | undefined;

      try {
        signal.throwIfAborted();
        if (emit) {
          const stream = candidateStream(
            count,
            (event) => {
              if (event.type === 'concept') {
                const safe = scrubSecretText(event.text, apiKey);
                emit({ type: 'concept', text: safe === event.text ? event.text : '' });
              } else {
                emit(event);
              }
            },
            accept, metrics,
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
          metrics?.report?.('parse');
          stream.finish();
          turn = stream.state();
        } else {
          const result = await callAiProvider(request, fetchFn);
          signal.throwIfAborted();
          if (result.reasoning) reasoningTracker.push(result.reasoning);
          if (metrics) metrics.phase = 'parse';
          turn = parseAiTurnFromModelOutput(result.text, metrics);
          if (turn) {
            for (const raw of turn.candidates) {
              if (candidates.length === count) break;
              accept(raw);
            }
          }
        }
        if (!turn) throw new AiStreamInterrupted('format');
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
      const finalReply = turn.reply ?? (!emit ? turn.concept : undefined);
      const replyText = finalReply ? scrubSecretText(finalReply, apiKey) : undefined;
      if (metrics) metrics.phase = 'validate';
      metrics?.report?.('validate');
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

      const instructions = input.chatOnly ? ['当前仅讨论，不修改画布。'] : [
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
      ].join('\n\n');

      const request = {
        metrics,
        task: input.chatOnly ? 'chat' as const : 'edit' as const,
        provider: stored.provider,
        baseUrl: stored.baseUrl,
        model: stored.model,
        apiKey,
        messages: modelHistory(input.messages),
        signal,
        reasoningEffort: input.reasoningEffort,
        systemPrompt: actionPrompt(true, input.chatOnly, stored.provider === 'ollama') + (input.chatOnly ? '' : '\n' + buildIconPrompt('edit')),
        userPrompt,
      };

      const reasoningTracker = createReasoningTracker(apiKey, emit);
      const parsedTurn = await resolveAction(request, input.chatOnly ? 'discussion' : 'canvas',
        fetchFn, emit, reasoningTracker.push, input.prompt);
      metrics?.report?.('decision');
      const reasoning = reasoningTracker.value();
      if (parsedTurn.action === 'reply') {
        const { reply, decision } = parsedTurn;
        emit?.({ type: 'reply', text: reply });
        if (decision) emit?.({ type: 'decision', decision });
        return { mode: 'reply', reply, decision, reasoning, svg: '', repaired: false, summary: reply };
      }
      if (parsedTurn.action !== 'edit') throw new AiStreamInterrupted('format');
      if (metrics) {
        metrics.requested = 1;
        metrics.phase = 'validate';
      }
      metrics?.report?.('validate');
      const rawEditedSvg = parsedTurn.svg;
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
          if (metrics) metrics.issue = 'unchanged';
          throw new AppError(422, ERROR_CODES.AI_SVG_INVALID, '图形没有有效变化，请调整说明');
        }
      }

      const rawSummary = parsedTurn.summary ?? parsedTurn.reply;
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
