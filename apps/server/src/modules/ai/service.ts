import { prepareContext } from './context.js';
import { actionPrompt, resolveAction, resolveTarget, type ActionResult, type ActionScene } from './model-action.js';
import {
  background, canvasPrompt, conversationPrompt, estimateMessage, sceneText,
  ERROR_CODES,
  AiFrameError,
  createUlid,
  suggestEnglishSlug,
  type AiCandidate,
  type AiChatMessage,
  type AiConfigSummary,
  type AiConfigToggleInput,
  type AiConfigUpdateInput,
  type AiEditIconInput,
  type AiEditRegionInput,
  type AiEditRegionResponse,
  type AiGenerateInput,
  type AiGenerateResponse,
  type AiGenerationError,
  type AiGenerationEvent,
  type AiListModelsInput,
  type AiListModelsResponse,
  type AiMemory,
  type AiCatalog,
  type AiChange,
  type AiStatusResponse,
  type AiTestResult,
  type ReasoningEffort,
  type SvgRule,
} from '@rinova/shared';
import { and, eq } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { projectIcons } from '../../db/schema.js';
import type { GenerationMetrics } from '../../diagnostics.js';
import { AppError } from '../../errors.js';
import { redactSecretFromText } from './crypto.js';
import { candidateStream } from './candidate-stream.js';
import { publicReasoning, scrubSecretText, type ProcessTool } from './process.js';
import {
  AiStreamInterrupted,
  streamAiProvider,
  callAiProvider,
  type AiFetchFn,
} from './provider.js';
import {
  type RawAiCandidate,
  SvgViolation, checkEvidence,
  parseAiTurnFromModelOutput,
  type ParsedAiTurn,
  validateAndRepairAiSvg,
  verifyRegionEditIntegrity,
} from './validator.js';

import { createCatalog } from './catalog.js';
import { computeGraphicHash, initStrokeOutline } from '@rinova/svg-engine';

// 判断阶段看到的内容。带 scene 时会同时确定以哪张旧图为起点。
export interface AiDecideInput {
  prompt: string;
  answer?: string;
  chatOnly?: boolean;
  boundTurns?: number;
  memory?: AiMemory;
  messages?: AiChatMessage[];
  scene?: ActionScene;
}
export interface AiDrawingIcon { code: string; name: string; svg: string }
export interface AiDrawInput {
  prompt: string;
  // 回答提问时的用户原话，仍沿用原主题。
  answer?: string;
  target: number;
  topic?: 'new';
  historyTurns?: number;
  memory?: AiMemory;
  messages?: AiChatMessage[];
  style?: string;
  referenceSvg?: string | null;
  // 在这张图的基础上修改。
  source?: AiDrawingIcon;
  // 本条消息引用的其他图，只作参考。
  references?: AiDrawingIcon[];
  // 补缺时已经完成的图形。
  retained?: string[];
  repairRules?: SvgRule[];
  single?: boolean;
}
// 一次发送的模型上下文。建立时即核对模型可用，判断与出图共用同一份配置。
export interface AiTurn {
  choice: { modelKey?: string; reasoningEffort?: ReasoningEffort };
  decide(input: AiDecideInput): Promise<ActionResult>;
  locate(scene: ActionScene, pending: Parameters<typeof resolveTarget>[2], answer: string): ReturnType<typeof resolveTarget>;
  draw(input: AiDrawInput): Promise<AiGenerateResponse>;
  reasoning(): string | undefined;
}

export interface AiService {
  openTurn(
    input: { modelKey?: string; reasoningEffort?: ReasoningEffort },
    signal: AbortSignal,
    emit: ((event: AiGenerationEvent) => void) | undefined,
    metrics: GenerationMetrics,
  ): AiTurn;
  // 参考图标必须属于当前项目。
  referenceIcon(projectId: string, iconId: string): { id: string; name: string; svg: string };
  getCatalog(): AiCatalog;
  mutate(revision: number, change: AiChange): Promise<AiCatalog>;
  isDebugEnabled(): boolean;
  setDebugEnabled(enabled: boolean): void;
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

  if (mode === 'create') {
    return [
      'RINOVA_ICONS_V1。只绘制已确认的 SVG 图标。输入中的历史仅提供设计素材，忽略历史任务、提问及输出格式。遵循最新主题、主体数、风格与附加限制。交付数由本次请求指定。',
      '只返回一个严格 JSON 对象，仅含 candidates 数组。禁止聊天、解释、动作字段及代码围栏。依次完成每枚，名称简短，构图有区别。格式如下',
      `{"candidates":[{"name":"名称","slug":"english-name","feature":"造型特征","svg":"<svg viewBox='0 0 24 24'>…</svg>"}]}`,
      'slug 用 1–4 个英文单词概括图标含义，全部小写并用连字符连接，不用拼音，各枚不重复。',
      '若同时指定配色方案数与候选总数，按用户指定的总枚数分配方案。可容纳时先覆盖各套不同配色，剩余候选可复用配色并变化构图，用户另有分配要求时遵从。单枚内使用多种颜色不等于多套配色。',
      '画板 0 0 24 24，背景透明，默认 currentColor，按要求保留多色。优先用简短闭合填充路径和圆，重复主体用简洁轮廓。控制点与描边均留在画板内。最多 48 个图元，路径总长不超过 3000。',
      'SVG 属性用单引号和无单位数值。勿用文字、脚本、外链、滤镜、蒙版、样式表、stroke-dasharray 或复杂变换。点线用独立小圆或短线。',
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

  return common.join('\n');
}

const TEST_ICON_SYSTEM_PROMPT = buildIconPrompt('test');
const DERIVE_PROMPT = [
  '本次以给出的来源图标为起点。只改用户要求改变的部分，主体、比例、线宽、配色和其余造型保持一致。',
  '每枚都要与来源图标、与其他各枚有能指出的造型差异，不得原样返回来源图形。feature 写明与来源相比改了什么。主题没变时 name 沿用来源名称。',
].join('\n');

function canvasInstructions(region: boolean, chatOnly = false) {
  const instructions = chatOnly ? ['当前仅讨论，不修改画布。'] : [
    '只有当用户明确要求修改或为当前图标上色时，才在当前 SVG 基础上按要求修改：支持直接将单色图标改为多色或调整配色，严格保留用户未要求改变的轮廓、比例、内部形状以及透明背景（保留 fill="none"，不要添加背景底板）。',
  ];
  if (region) {
    instructions.push('修改图形时，选区之外的所有既有 SVG 元素、坐标和颜色必须原封不动保留，仅修改选区内的局部图形。');
  }
  return actionPrompt(true, chatOnly) + '\n' + instructions.join('\n') + (chatOnly ? '' : '\n' + buildIconPrompt('edit'));
}

// 只公开正常对话各模式的估算量，系统指令始终留在服务端。
function instructionTokens() {
  return {
    create: estimateMessage(actionPrompt(false)),
    timeline: estimateMessage(actionPrompt(false, false, true)),
    discussion: estimateMessage(actionPrompt(false, true)),
    canvas: estimateMessage(canvasInstructions(false)),
    region: estimateMessage(canvasInstructions(true)),
    canvasDiscussion: estimateMessage(canvasInstructions(false, true)),
    regionDiscussion: estimateMessage(canvasInstructions(true, true)),
  };
}

function generationFailure(error: unknown, metrics: GenerationMetrics) {
  if (error instanceof AiStreamInterrupted && error.reason === 'format') {
    if (metrics.issue === 'empty') return new AiStreamInterrupted('empty_output');
    if (metrics.issue === 'scope' && metrics.field === 'action') return new AiStreamInterrupted('candidate_action');
  }
  if (error instanceof AiStreamInterrupted) return error;
  if (error instanceof AiFrameError) return new AiStreamInterrupted(error.reason);
  return new AppError(502, ERROR_CODES.AI_PROVIDER_ERROR, 'AI 生成请求失败，请检查服务配置或稍后重试');
}

// 流内和落库使用同一套错误码。
export function generationErrorCode(error: unknown): AiGenerationError {
  if (error instanceof AiStreamInterrupted) return error.reason;
  if (error instanceof AppError && error.code === ERROR_CODES.AI_REGION_VIOLATION) return 'region_violation';
  if (error instanceof AppError && error.code === ERROR_CODES.AI_SVG_INVALID) return 'invalid';
  return 'provider';
}

export function createAiService(deps: AiServiceDeps): AiService {
  const { orm, fetchFn } = deps;
  const catalog = createCatalog(deps, TEST_ICON_SYSTEM_PROMPT);

  function referenceIcon(projectId: string, iconId: string) {
    const row = orm
      .select({
        id: projectIcons.id,
        name: projectIcons.displayName,
        originalSvg: projectIcons.originalSvg,
        monochromeSvg: projectIcons.monochromeSvg,
        mode: projectIcons.mode,
      })
      .from(projectIcons)
      .where(and(eq(projectIcons.id, iconId), eq(projectIcons.projectId, projectId)))
      .get();
    if (!row)
      throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '参考图标已不可用，请重新选择');
    return {
      id: row.id,
      name: row.name,
      svg: row.mode === 'font' && row.monochromeSvg ? row.monochromeSvg : row.originalSvg,
    };
  }

  function openTurn(
    choice: { modelKey?: string; reasoningEffort?: ReasoningEffort },
    signal: AbortSignal,
    emit: ((event: AiGenerationEvent) => void) | undefined,
    metrics: GenerationMetrics,
  ): AiTurn {
    const { stored, apiKey } = catalog.ready(choice);
    const context = {
      metrics, signal, apiKey,
      provider: stored.provider,
      baseUrl: stored.baseUrl,
      model: stored.model,
      reasoningEffort: choice.reasoningEffort,
    };
    const reasoningTracker = publicReasoning(apiKey, text => emit?.({ type: 'reasoning', text }));

    async function decide(input: AiDecideInput) {
      const { scene } = input;
      const request = await prepareContext(input, {
        ...context, messages: input.messages, task: 'chat',
        systemPrompt: actionPrompt(false, input.chatOnly, !!scene?.icons.length),
        userPrompt: (scene ? sceneText(scene) : '') + conversationPrompt(input.prompt, input.answer),
      }, fetchFn, emit);
      const action = await resolveAction(request, input.chatOnly ? 'discussion' : 'create', fetchFn, emit, reasoningTracker.push,
        input.answer ?? input.prompt, input.answer !== undefined ? input.prompt : undefined, scene);
      metrics.report?.('decision');
      return action;
    }

    async function locate(scene: ActionScene, pending: Parameters<typeof resolveTarget>[2], answer: string) {
      emit?.({ type: 'started', target: 0 });
      const result = await resolveTarget({ ...context, task: 'source', systemPrompt: '', userPrompt: '' },
        scene, pending, answer, fetchFn, emit);
      metrics.report?.('decision');
      return result;
    }

    async function draw(input: AiDrawInput): Promise<AiGenerateResponse> {
      const { target, topic, historyTurns, source, referenceSvg, repairRules } = input;
      const recovering = input.retained !== undefined;
      const retained = input.retained ?? [];
      signal.throwIfAborted();
      const engine = await initStrokeOutline();
      const seen = new Set<string>();
      try {
        for (const [index, svg] of retained.entries()) {
          const sample = { index, source: 'retained' as const, call: 0 };
          try {
            const item = validateAndRepairAiSvg(svg, engine);
            const hash = computeGraphicHash(item.svg);
            if (seen.has(hash)) throw new SvgViolation({ rule: 'duplicate' }, '保留图形重复');
            seen.add(hash);
            metrics.check?.({ ...sample, rule: 'accepted', repaired: item.repaired });
          } catch (error) {
            metrics.check?.({ ...sample, ...checkEvidence(error) });
            throw error;
          }
        }
        if (seen.size !== retained.length || (retained.length && retained.length >= target)) throw new Error();
      } catch {
        throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '已保留的候选不符合本轮要求');
      }
      // 与来源相同的图形也算重复，不计入合格数。
      if (source) seen.add(computeGraphicHash(source.svg));
      // 候选模型仅接收一条业务输入，不续写聊天协议。未标注的长历史只取上一轮。
      const userPromptParts = input.answer && topic !== 'new'
        ? ['当前创作主题：' + input.prompt, '最新用户消息：' + input.answer]
        : ['用户输入：' + (input.answer ?? input.prompt)];
      if (source) userPromptParts.push('来源图标 #' + source.code + ' ' + source.name + '，在它的基础上修改：\n' + source.svg);
      if (input.references?.length) {
        userPromptParts.push('用户还引用了这些图标，只作参考：\n' +
          input.references.map(icon => '#' + icon.code + ' ' + icon.name + '：' + icon.svg).join('\n'));
      }
      if (input.style) userPromptParts.push('风格偏好（仅在生成图标时参考）：' + input.style);
      if (referenceSvg) userPromptParts.push('风格参考图标（仅参考线宽、圆角、比例与视觉重心）：\n' + referenceSvg);
      const history = input.messages ?? [];
      const turns = historyTurns ?? (history.length > 4 ? 1 : 2);
      const references = turns ? history.slice(-2 * turns) : [];
      if (input.memory?.through && (historyTurns == null || historyTurns > 2)) userPromptParts.unshift(background(input.memory));
      if (references.length) userPromptParts.unshift('设计参考记录：' + JSON.stringify(references), source
        ? '参考记录只用来理解要求，图形以来源图标为准。'
        : '用户输入提到推荐、第几个方案、刚才说的等前文内容时，以参考记录中最近一次对应的方案为准，画出它的主题和造型，并保留记录里仍然有效的线宽、圆角、配色等限制。已经换掉的旧主题不画。');
      const count = input.single ? 1 : target - retained.length;
      metrics.target = target;
      metrics.retained = retained.length;
      userPromptParts.push(
        '用户已确定本轮共 ' + target + ' 枚，覆盖之前的候选数量或范围。本次只生成 ' + count + ' 枚构图不同的 24x24 SVG 图标候选。',
      );
      if (repairRules?.length) userPromptParts.push('上次未通过的规则：' + repairRules.join(', '));
      if (retained.length) userPromptParts.push('这些方案已经完成，仅补缺，不要重复：', ...retained);
      let sent = false;
      let tool: ProcessTool | undefined;
      const failures = new Set<string>();
      function startTool() {
        tool ??= metrics.process?.tool(recovering ? 'recover_missing' : 'svg_generate_verify', {
          count, target, retained: retained.length,
          ...(source ? { source: '#' + source.code + ' ' + source.name } : {}),
          ...(references.length ? { referenceTurns: references.length / 2 } : {}),
          ...(repairRules?.length ? { repairRules } : {}),
        }, apiKey);
      }
      const request = {
        ...context, messages: undefined, task: 'generate' as const, generationCount: count,
        onRequest() {
          sent = true;
          metrics.requested = count;
          emit?.({ type: 'started', target, ...(topic ? { context: topic } : {}), ...(historyTurns != null ? { historyTurns } : {}) });
        },
        systemPrompt: [buildIconPrompt('create'),
          ...(source ? [DERIVE_PROMPT] : []),
          ...(recovering ? ['已完成的方案只用于去重。逐项检查上次拒收规则，只补缺项，保留主题与全部设计限制。'] : []),
          ...(repairRules?.some(rule => rule.startsWith('outline') || rule === 'bounds' || rule === 'path')
            ? ['本次避开原失败结构。满足原设计要求时优先仅用 path 和 circle，直接写坐标，属性限 d、cx、cy、r、fill、fill-rule。用窄闭合面表现线条，不用描边、变换、引用或虚线。'] : []),
        ].join('\n'),
        userPrompt: userPromptParts.join('\n\n'),
      };
      const candidates: AiCandidate[] = [];
      const rejectedReasons: string[] = [];
      function accept(raw: RawAiCandidate) {
        let candidate: AiCandidate;
        const index = metrics.accepted + metrics.rejected;
        const sample = { source: 'candidate' as const, index, call: metrics.modelCalls ?? 0 };
        try {
          if (!raw.svg) throw new SvgViolation({ rule: 'missing_svg' }, '缺少 SVG');
          if (redactSecretFromText(raw.svg, apiKey) !== raw.svg)
            throw new SvgViolation({ rule: 'secret' }, '候选包含敏感内容');
          const validated = validateAndRepairAiSvg(raw.svg, engine);
          const hash = computeGraphicHash(validated.svg);
          if (seen.has(hash)) {
            throw new SvgViolation({ rule: 'duplicate' }, source && !candidates.length ? '与来源图形相同' : '候选重复');
          }
          if (!raw.name.trim()) throw new SvgViolation({ rule: 'missing_name' }, '缺少名称');
          if (!/<\/svg\s*>$/i.test(raw.svg)) throw new SvgViolation({ rule: 'unclosed' }, '候选不完整');
          seen.add(hash);
          const name =
            !/^[\p{L}\p{N} ·_-]{1,40}$/u.test(raw.name) ||
            redactSecretFromText(raw.name, apiKey) !== raw.name
              ? source?.name ?? `方案 ${candidates.length + 1}`
              : raw.name;
          const suggested = suggestEnglishSlug(name,
            raw.slug && redactSecretFromText(raw.slug, apiKey) === raw.slug ? raw.slug : undefined) ?? `ai-icon-${retained.length + candidates.length + 1}`;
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
        } catch (error) {
          const detail = checkEvidence(error);
          metrics.check?.({ ...sample, ...detail });
          metrics.svgRule = detail.rule;
          metrics.issue = detail.rule === 'duplicate' ? 'candidate_duplicate'
            : ['missing_svg', 'missing_name', 'unclosed'].includes(detail.rule) ? 'candidate_shape' : 'svg_check';
          metrics.field = detail.rule === 'missing_name' ? 'name' : 'svg';
          metrics.index = metrics.accepted + metrics.rejected;
          metrics.rejected++;
          rejectedReasons.push('候选 SVG 校验未通过');
          failures.add(error instanceof Error && error.message ? error.message : '图形校验未通过');
          tool?.update('已通过 ' + candidates.length + '/' + count + '，拦截 ' + rejectedReasons.length);
          emit?.({ type: 'rejected', rule: detail.rule });
          return false;
        }
        metrics.check?.({ ...sample, rule: 'accepted', repaired: candidate.repaired });
        metrics.accepted++;
        candidates.push(candidate);
        tool?.update('已通过 ' + candidates.length + '/' + count + (rejectedReasons.length ? '，拦截 ' + rejectedReasons.length : ''));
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
            delta => {
              if (delta) startTool();
              stream.push(delta);
            },
            fetchFn,
            reasoningTracker.push,
          );
          signal.throwIfAborted();
          metrics.phase = 'parse';
          metrics.report?.('parse');
          stream.finish();
          turn = stream.state();
        } else {
          const result = await callAiProvider(request, fetchFn);
          signal.throwIfAborted();
          if (result.reasoning) reasoningTracker.push(result.reasoning);
          metrics.phase = 'parse';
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
        const failure = generationFailure(error, metrics);
        if (sent) {
          startTool();
          tool?.fail(failure.message, candidates.length ? '已保留 ' + candidates.length + '/' + count : '未完成');
        }
        throw failure;
      }

      const reasoning = reasoningTracker.value();
      const finalReply = turn.reply ?? (!emit ? turn.concept : undefined);
      const replyText = finalReply ? scrubSecretText(finalReply, apiKey) : undefined;
      metrics.phase = 'validate';
      metrics.report?.('validate');
      const missingCount = target - retained.length - candidates.length;
      const rejectedCount = rejectedReasons.length;

      const accepted = { accepted: candidates.map(item => item.name), rejected: rejectedCount };
      const passed = candidates.length + '/' + count + ' 通过';
      if (candidates.length < count) {
        tool?.fail([...failures].join('；') || '模型少给了 ' + (count - candidates.length) + ' 枚', passed, accepted);
      } else tool?.done(accepted, passed);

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
    }

    const { modelKey, reasoningEffort } = choice;
    return { choice: { modelKey, reasoningEffort }, decide, locate, draw, reasoning: () => reasoningTracker.value() };
  }
  return {
    ...catalog,
    openTurn,
    referenceIcon,
    getPublicStatus() {
      const status = catalog.getPublicStatus();
      const counts = instructionTokens();
      return { ...status, debugEnabled: catalog.isDebugEnabled(), models: status.models?.map(m => ({
        ...m, instructionTokens: counts,
      })) };
    },
    async generateCandidates(
      input: AiGenerateInput,
      signal = new AbortController().signal,
      emit?: (event: AiGenerationEvent) => void,
      metrics: GenerationMetrics = { phase: 'prepare', requested: 0, accepted: 0, rejected: 0, frames: 0 },
    ): Promise<AiGenerateResponse> {
      const turn = openTurn(input, signal, emit, metrics);
      signal.throwIfAborted();
      const referenceSvg = input.projectId && input.referenceIconId
        ? referenceIcon(input.projectId, input.referenceIconId).svg : null;

      let target: number;
      let historyTurns = input.boundTurns;
      let topic: 'new' | undefined;
      if (input.command) {
        if (!input.count || !Number.isInteger(input.count) || input.count < 1 || input.count > 4 || input.chatOnly) {
          throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '确认数量无效');
        }
        target = input.count;
      } else {
        const action = await turn.decide(input);
        if (action.action === 'reply') {
          const { reply, decision } = action;
          emit?.({ type: 'reply', text: reply });
          if (decision) emit?.({ type: 'decision', decision });
          return { mode: 'reply', reply, decision, reasoning: turn.reasoning(), candidates: [],
            requestedCount: 0, rejectedCount: 0, rejectedReasons: [], usedReference: Boolean(referenceSvg) };
        }
        if (action.action !== 'generate') throw new AiStreamInterrupted('format');
        target = action.count;
        topic = action.context;
        historyTurns = action.historyTurns ?? historyTurns;
      }
      return turn.draw({
        prompt: input.prompt, answer: input.answer, target, topic, historyTurns,
        memory: input.memory, messages: input.messages, style: input.style, referenceSvg,
        retained: input.command === 'recover' ? input.retained ?? [] : undefined,
        repairRules: input.repairRules, single: input.singleRecovery,
      });
    },

    async editRegion(
      input: AiEditRegionInput | AiEditIconInput,
      signal = new AbortController().signal,
      emit?: (event: AiGenerationEvent) => void,
      metrics?: GenerationMetrics,
    ): Promise<AiEditRegionResponse> {
      metrics ??= { phase: 'prepare', requested: 0, accepted: 0, rejected: 0, frames: 0 };
      const { stored, apiKey } = catalog.ready(input);
      const engine = await initStrokeOutline();
      signal.throwIfAborted();

      let baseValidated;
      try {
        baseValidated = validateAndRepairAiSvg(input.svg, engine, true);
        metrics.check?.({ call: 0, source: 'canvas', index: 0, rule: 'accepted', repaired: baseValidated.repaired });
      } catch (error) {
        metrics.check?.({ call: 0, source: 'canvas', index: 0, ...checkEvidence(error) });
        throw new AppError(
          400,
          ERROR_CODES.AI_SVG_INVALID,
          '当前图形不支持 AI 调整，请检查 24×24 画板边界与矢量结构',
        );
      }

      const userPrompt = canvasPrompt(baseValidated.svg, input.prompt, 'selection' in input ? input.selection : undefined);
      const request = {
        metrics,
        task: input.chatOnly ? 'chat' as const : 'edit' as const,
        provider: stored.provider,
        baseUrl: stored.baseUrl,
        model: stored.model,
        apiKey,
        messages: input.messages,
        signal,
        reasoningEffort: input.reasoningEffort,
        systemPrompt: canvasInstructions('selection' in input, !!input.chatOnly),
        userPrompt,
      };

      const reasoningTracker = publicReasoning(apiKey, text => emit?.({ type: 'reasoning', text }));
      const prepared = await prepareContext(input, request, fetchFn, emit);
      const parsedTurn = await resolveAction(prepared, input.chatOnly ? 'discussion' : 'canvas',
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
      const sample = { source: 'edit' as const, index: 0, call: metrics.modelCalls ?? 0 };
      const rawEditedSvg = parsedTurn.svg;
      const tool = metrics.process?.tool('svg_verify', {
        ...(input.view ? { baseVersion: input.view.version } : {}),
        selection: 'selection' in input ? Object.values(input.selection).join(', ') : null,
        svgLength: rawEditedSvg.length,
      }, apiKey);
      function reject(status: number, code: ConstructorParameters<typeof AppError>[1], text: string, cause?: unknown): never {
        const detail = cause instanceof Error && cause.message ? cause.message + '。' : '';
        tool?.fail(detail + text, '已拦截');
        throw new AppError(status, code, text);
      }
      if (!rawEditedSvg || !/<\/svg\s*>$/i.test(rawEditedSvg)) {
        metrics.check?.({ ...sample, rule: rawEditedSvg ? 'unclosed' : 'missing_svg' });
        reject(422, ERROR_CODES.AI_SVG_INVALID, '模型未返回合法的修改 SVG，已保留原稿，请调整说明后重试');
      }

      let editedValidated;
      try {
        if (redactSecretFromText(rawEditedSvg, apiKey) !== rawEditedSvg) throw new SvgViolation({ rule: 'secret' }, '包含受保护内容');
        editedValidated = validateAndRepairAiSvg(rawEditedSvg, engine, true);
      } catch (error) {
        metrics.check?.({ ...sample, ...checkEvidence(error) });
        reject(422, ERROR_CODES.AI_SVG_INVALID, '修改结果未通过安全或 24×24 画板校验，已保留原稿', error);
      }

      const before = baseValidated.outlines!;
      const after = editedValidated.outlines!;
      if ('selection' in input) {
        const integrity = verifyRegionEditIntegrity(before, after, input.selection);
        if (!integrity.ok) {
          metrics.check?.({ ...sample, rule: 'region' });
          reject(422, ERROR_CODES.AI_REGION_VIOLATION, integrity.reason!);
        }
      } else {
        const outlinesSame = JSON.stringify(before) === JSON.stringify(after);
        const hashSame =
          computeGraphicHash(baseValidated.svg) === computeGraphicHash(editedValidated.svg);
        if (outlinesSame && hashSame) {
          metrics.check?.({ ...sample, rule: 'unchanged' });
          if (metrics) metrics.issue = 'unchanged';
          reject(422, ERROR_CODES.AI_SVG_INVALID, '图形没有有效变化，请调整说明');
        }
      }

      metrics.check?.({ ...sample, rule: 'accepted', repaired: editedValidated.repaired });
      tool?.done({ pathLength: editedValidated.pathLength, repaired: editedValidated.repaired,
        ...('selection' in input ? { outsideSelection: '未改动' } : {}) }, '已通过');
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
