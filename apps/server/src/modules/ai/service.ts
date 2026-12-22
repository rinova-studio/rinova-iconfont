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
  isOffTopicIconPrompt,
  parseCandidatesFromModelOutput,
  validateAndRepairAiSvg,
  verifyRegionEditIntegrity,
} from './validator.js';

import { createCatalog } from './catalog.js';
import { initStrokeOutline } from '@rinova/svg-engine';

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
  editRegion(input: AiEditRegionInput | AiEditIconInput, signal?: AbortSignal): Promise<AiEditRegionResponse>;
}

export interface AiServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  secret: string;
  fetchFn?: AiFetchFn;
}

function buildIconPrompt(streaming: boolean) {
  const intro = streaming ? '"concept":"给用户看的中文设计构思",' : '';
  return [
    '你是专业的单色图标矢量设计师，只负责生成或修改 24x24 viewBox 的极简 SVG 图标。',
    '硬性输出约束：',
    '1. 只返回严格 JSON，JSON 外不附带文字或 Markdown。',
    '2. 每个 SVG 必须为 viewBox="0 0 24 24"、单色（仅使用 currentColor 或单一描边/填充）、无脚本、无外链、无滤镜、路径简洁适合字体编译。',
    '3. 生成多套候选时返回 {' +
      intro +
      '"candidates":[{"name":"简短中文名","feature":"一句简短中文造型特征","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}]}。',
    '4. 未指定选区时，在当前 SVG 上按本轮要求修改，保留未提及的细节和整体风格，返回一个含 summary 和 svg 的 JSON 对象。指定选区时必须原封不动保留选区外的全部原有 SVG 元素，仅修改指定矩形选区内的局部图形，返回 {"summary":"修改说明","svg":"<svg ...>...</svg>"}。',
  ].join('\n');
}

const ICON_SYSTEM_PROMPT = buildIconPrompt(false);

export function createAiService(deps: AiServiceDeps): AiService {
  const { orm, fetchFn } = deps;
  const catalog = createCatalog(deps, ICON_SYSTEM_PROMPT);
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
      if (
        isOffTopicIconPrompt(input.prompt) ||
        (input.style && input.style.trim().length > 1 && isOffTopicIconPrompt(input.style))
      ) {
        throw new AppError(
          400,
          ERROR_CODES.AI_INVALID_REQUEST,
          'AI 创作仅支持单色图标生成与局部修改，请输入具体的图标用途和视觉风格描述',
        );
      }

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

      const count = Math.min(4, Math.max(1, input.count ?? 1));
      const userPromptParts = [
        `请根据以下需求生成 ${count} 套构图不同、简洁清晰的单色 24x24 SVG 图标候选：`,
        `图标描述：${input.prompt}`,
      ];
      if (input.style) {
        userPromptParts.push(`风格偏好：${input.style}`);
      }
      if (referenceSvg) {
        userPromptParts.push(
          `请参考以下单枚授权图标的线宽、圆角、缩放比例与视觉重心（仅作风格参考，不要直接照抄）：\n${referenceSvg}`,
        );
      }
      if (emit) {
        userPromptParts.push(
          '请在同一份 JSON 中先写 concept，再写 candidates。concept 是直接给用户看的设计提案。',
          '用自然的中文对话语气写一到两句，约三十到六十字，结合这次主题说明会怎样用轮廓、线条或留白突出辨识特征。',
          '只写最终设计意图，使用汉字和中文标点。不要复述指令、展示思考过程、代码、链接或密钥。',
        );
      }
      const request = {
        metrics,
        generationCount: count,
        provider: stored.provider,
        baseUrl: stored.baseUrl,
        model: stored.model,
        apiKey,
        reasoningEffort: input.reasoningEffort,
        systemPrompt: buildIconPrompt(Boolean(emit)),
        userPrompt: userPromptParts.join('\n\n'),
        signal,
      };
      const candidates: AiCandidate[] = [];
      const rejectedReasons: string[] = [];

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

      let received: number;
      try {
        signal.throwIfAborted();
        if (emit) {
          emit({ type: 'started' });
          const stream = candidateStream(
            count,
            (event) => {
              if (event.type === 'concept' && apiKey && event.text.includes(apiKey))
                emit({ type: 'concept', text: '' });
              else emit(event);
            },
            accept,
          );
          await streamAiProvider(
            request,
            () => {
              emit({ type: 'connected' });
            },
            stream.push,
            fetchFn,
          );
          signal.throwIfAborted();
          if (metrics) metrics.phase = 'parse';
          received = stream.finish();
        } else {
          const result = await callAiProvider(request, fetchFn);
          signal.throwIfAborted();
          if (metrics) metrics.phase = 'parse';
          const raw = parseCandidatesFromModelOutput(result.text, true).slice(0, count);
          if (!raw.length) throw new AiStreamInterrupted('format');
          raw.forEach(accept);
          received = raw.length;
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

      if (metrics) metrics.phase = 'validate';
      const missingCount = Math.max(0, count - received);
      const rejectedCount = rejectedReasons.length + missingCount;

      if (candidates.length === 0) {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          rejectedReasons[0] ?? '模型未返回符合规范的单色 SVG 候选，请调整描述后重试',
          { rejectedReasons },
        );
      }

      return {
        candidates,
        requestedCount: count,
        rejectedCount,
        rejectedReasons,
        usedReference: Boolean(referenceSvg),
      };
    },

    async editRegion(
      input: AiEditRegionInput | AiEditIconInput,
      signal?: AbortSignal,
    ): Promise<AiEditRegionResponse> {
      const { stored, apiKey } = catalog.ready(input);
      const engine = await initStrokeOutline();
      signal?.throwIfAborted();

      if (isOffTopicIconPrompt(input.prompt)) {
        throw new AppError(
          400,
          ERROR_CODES.AI_INVALID_REQUEST,
          '请描述具体的图标视觉修改要求',
        );
      }

      let baseValidated;
      try {
        baseValidated = validateAndRepairAiSvg(input.svg, engine, true);
      } catch (err) {
        throw new AppError(
          400,
          ERROR_CODES.AI_SVG_INVALID,
          '当前图形不支持 AI 调整，请使用简单单色图形并检查边界',
        );
      }

      const instructions = ['仅修改用户指定的特征，延续原稿的其余细节。'];
      if ('selection' in input) {
        const { x, y, width, height } = input.selection;
        instructions.push(
          `用户框选了局部区域：x=${x}, y=${y}, width=${width}, height=${height}。`,
          '选区之外的所有既有 SVG 元素必须原封不动保留，仅修改选区内的局部图形。',
        );
      }
      const userPrompt = [
        '当前 24x24 单色 SVG 原稿如下：',
        baseValidated.svg,
        ...instructions,
        `修改指令：${input.prompt}`,
        '严格返回 JSON：{"summary":"简短说明改动","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}',
      ].join('\n\n');

      let completionText = '';
      try {
        const res = await callAiProvider(
          {
            provider: stored.provider,
            baseUrl: stored.baseUrl,
            model: stored.model,
            apiKey,
            signal,
            reasoningEffort: input.reasoningEffort,
            systemPrompt: ICON_SYSTEM_PROMPT,
            userPrompt,
          },
          fetchFn,
        );
        completionText = res.text;
      } catch (err) {
        if (err instanceof AiStreamInterrupted && err.reason === 'effort_incompatible') throw err;
        throw new AppError(502, ERROR_CODES.AI_PROVIDER_ERROR, '图标调整连接失败，原图已保留');
      }
      signal?.throwIfAborted();
      const parsedList = parseCandidatesFromModelOutput(completionText);
      if (parsedList.length === 0) {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          '模型未返回合法的修改 SVG，已保留原稿，请调整说明后重试',
        );
      }

      let editedValidated;
      try {
        const svg = parsedList[0]!.svg;
        if (redactSecretFromText(svg, apiKey) !== svg) throw new Error();
        editedValidated = validateAndRepairAiSvg(svg, engine, true);
      } catch (err) {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          '修改结果未通过安全或单色校验，已保留原稿',
        );
      }

      const before = baseValidated.outlines!;
      const after = editedValidated.outlines!;
      if ('selection' in input) {
        const integrity = verifyRegionEditIntegrity(before, after, input.selection);
        if (!integrity.ok) {
          throw new AppError(422, ERROR_CODES.AI_REGION_VIOLATION, integrity.reason!);
        }
      } else if (JSON.stringify(before) === JSON.stringify(after)) {
        throw new AppError(422, ERROR_CODES.AI_SVG_INVALID, '图形没有有效变化，请调整说明');
      }

      const feature = parsedList[0]?.feature;
      const summary = feature && redactSecretFromText(feature, apiKey) === feature
        ? feature
        : 'selection' in input ? '已调整选区内的图形' : '已基于当前图形调整';
      return {
        svg: editedValidated.svg,
        repaired: editedValidated.repaired,
        summary,
      };
    },
  };
}
