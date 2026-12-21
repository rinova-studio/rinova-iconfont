import {
  ERROR_CODES,
  createUlid,
  suggestSlugFromFileName,
  type AiCandidate,
  type AiConfigSummary,
  type AiConfigToggleInput,
  type AiConfigUpdateInput,
  type AiEditRegionInput,
  type AiEditRegionResponse,
  type AiGenerateInput,
  type AiGenerateResponse,
  type AiGenerationEvent,
  type AiListModelsInput,
  type AiListModelsResponse,
  type AiProvider,
  type AiServiceMode,
  type AiStatusResponse,
  type AiTestResult,
  type AiTestStatus,
} from '@rinova/shared';
import { and, eq } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { projectIcons, systemSettings } from '../../db/schema.js';
import { AppError } from '../../errors.js';
import { decryptSecret, encryptSecret, redactSecretFromText } from './crypto.js';
import { candidateStream } from './candidate-stream.js';
import { AiStreamInterrupted, supportedEfforts, streamAiProvider, callAiProvider, listAiProviderModels, type AiFetchFn } from './provider.js';
import {
  type RawAiCandidate,
  isOffTopicIconPrompt,
  parseCandidatesFromModelOutput,
  validateAndRepairAiSvg,
  verifyRegionEditIntegrity,
} from './validator.js';

const AI_CONFIG_SETTING_KEY = 'ai_config';

interface StoredAiConfig {
  enabled: boolean;
  mode: AiServiceMode;
  provider: AiProvider;
  baseUrl: string;
  model: string;
  encryptedApiKey: string | null;
  lastTestStatus: AiTestStatus;
  lastTestedAt: number | null;
  lastTestMessage: string | null;
  updatedAt: number | null;
}

const DEFAULT_STORED_CONFIG: StoredAiConfig = {
  enabled: false,
  mode: 'cloud',
  provider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  encryptedApiKey: null,
  lastTestStatus: 'untested',
  lastTestedAt: null,
  lastTestMessage: null,
  updatedAt: null,
};

export interface AiService {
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
  ): Promise<AiGenerateResponse>;
  editRegion(input: AiEditRegionInput): Promise<AiEditRegionResponse>;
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
    '你是专业的单色图标矢量设计师，只负责生成或局部修改 24x24 viewBox 的极简 SVG 图标。',
    '硬性输出约束：',
    '1. 只返回严格 JSON，JSON 外不附带文字或 Markdown。',
    '2. 每个 SVG 必须为 viewBox="0 0 24 24"、单色（仅使用 currentColor 或单一描边/填充）、无脚本、无外链、无滤镜、路径简洁适合字体编译。',
    '3. 生成多套候选时返回 {' + intro + '"candidates":[{"name":"简短中文名","svg":"<svg viewBox=\\"0 0 24 24\\" ...>...</svg>"}]}。',
    '4. 局部修改时必须原封不动保留选区外的全部原有 SVG 元素，仅修改指定矩形选区内的局部图形，返回 {"summary":"修改说明","svg":"<svg ...>...</svg>"}。',
  ].join('\n');
}

const ICON_SYSTEM_PROMPT = buildIconPrompt(false);

function toSummary(stored: StoredAiConfig): AiConfigSummary {
  return {
    enabled: stored.enabled,
    mode: stored.mode,
    provider: stored.provider,
    baseUrl: stored.baseUrl,
    model: stored.model,
    hasApiKey: Boolean(stored.encryptedApiKey),
    lastTestStatus: stored.lastTestStatus,
    lastTestedAt: stored.lastTestedAt,
    lastTestMessage: stored.lastTestMessage,
    updatedAt: stored.updatedAt,
  };
}

export function createAiService(deps: AiServiceDeps): AiService {
  const { orm, secret, fetchFn } = deps;

  function loadStored(): StoredAiConfig {
    const row = orm
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, AI_CONFIG_SETTING_KEY))
      .get();
    if (!row) {
      return { ...DEFAULT_STORED_CONFIG };
    }
    try {
      const parsed = JSON.parse(row.valueJson) as Partial<StoredAiConfig>;
      return {
        ...DEFAULT_STORED_CONFIG,
        ...parsed,
        updatedAt: parsed.updatedAt ?? row.updatedAt,
      };
    } catch {
      return { ...DEFAULT_STORED_CONFIG };
    }
  }

  function saveStored(config: StoredAiConfig): void {
    const now = config.updatedAt ?? Date.now();
    const payload = JSON.stringify({ ...config, updatedAt: now });
    orm
      .insert(systemSettings)
      .values({
        key: AI_CONFIG_SETTING_KEY,
        valueJson: payload,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: systemSettings.key,
        set: {
          valueJson: payload,
          updatedAt: now,
        },
      })
      .run();
  }

  function resolvePlainKey(stored: StoredAiConfig): string | null {
    if (!stored.encryptedApiKey) {
      return null;
    }
    try {
      return decryptSecret(stored.encryptedApiKey, secret);
    } catch {
      throw new AppError(
        500,
        ERROR_CODES.AI_INVALID_CONFIG,
        '已保存的 AI 密钥无法解密，请重新填写并保存密钥',
      );
    }
  }

  function ensureReadyConfig(): { stored: StoredAiConfig; apiKey: string | null } {
    const stored = loadStored();
    if (!stored.enabled) {
      throw new AppError(400, ERROR_CODES.AI_DISABLED, 'AI 图标创作服务未启用，请联系管理员配置并启用');
    }
    if (stored.lastTestStatus !== 'passed') {
      throw new AppError(400, ERROR_CODES.AI_NOT_TESTED, 'AI 服务尚未通过连接与合规测试');
    }
    const apiKey = resolvePlainKey(stored);
    if (stored.mode !== 'local' && !apiKey) {
      throw new AppError(400, ERROR_CODES.AI_INVALID_CONFIG, '云端或自定义 AI 服务缺少 API 密钥');
    }
    return { stored, apiKey };
  }

  return {
    getAdminConfig(): AiConfigSummary {
      return toSummary(loadStored());
    },

    updateAdminConfig(input: AiConfigUpdateInput): AiConfigSummary {
      const prev = loadStored();
      let encryptedApiKey = prev.encryptedApiKey;
      if (input.clearApiKey) {
        encryptedApiKey = null;
      } else if (typeof input.apiKey === 'string' && input.apiKey.trim().length > 0) {
        encryptedApiKey = encryptSecret(input.apiKey.trim(), secret);
      }

      if (input.mode !== 'local' && !encryptedApiKey) {
        throw new AppError(
          400,
          ERROR_CODES.AI_INVALID_CONFIG,
          '云端或自定义兼容服务需要填写 API 密钥（本地模式可免密）',
        );
      }

      const next: StoredAiConfig = {
        enabled: false,
        mode: input.mode,
        provider: input.provider,
        baseUrl: input.baseUrl.trim(),
        model: input.model.trim(),
        encryptedApiKey,
        lastTestStatus: 'untested',
        lastTestedAt: null,
        lastTestMessage: '配置已变更，请重新测试连接并通过 SVG 合规校验后再启用',
        updatedAt: Date.now(),
      };
      saveStored(next);
      return toSummary(next);
    },

    async listAdminModels(input: AiListModelsInput): Promise<AiListModelsResponse> {
      const stored = loadStored();
      let apiKey: string | null = null;
      if (typeof input.apiKey === 'string' && input.apiKey.trim().length > 0) {
        apiKey = input.apiKey.trim();
      } else if (!input.clearApiKey) {
        apiKey = resolvePlainKey(stored);
      }

      if (input.mode !== 'local' && !apiKey) {
        throw new AppError(
          400,
          ERROR_CODES.AI_INVALID_CONFIG,
          '请先填写 API Key（或保留已保存的密钥）后再获取模型列表',
        );
      }

      try {
        const models = await listAiProviderModels(
          {
            provider: input.provider,
            baseUrl: input.baseUrl.trim(),
            apiKey,
            timeoutMs: 15_000,
          },
          fetchFn,
        );
        return {
          models,
          fetchedAt: Date.now(),
        };
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : '获取模型列表失败';
        throw new AppError(
          502,
          ERROR_CODES.AI_PROVIDER_ERROR,
          redactSecretFromText(rawMsg, apiKey),
        );
      }
    },

    async testAdminConfig(): Promise<{ config: AiConfigSummary; result: AiTestResult }> {
      const stored = loadStored();
      const apiKey = resolvePlainKey(stored);
      if (stored.mode !== 'local' && !apiKey) {
        throw new AppError(400, ERROR_CODES.AI_INVALID_CONFIG, '请先填写 API 密钥后再测试连接');
      }

      const testedAt = Date.now();
      let connected = false;
      let svgCompliant = false;
      let sampleSvg: string | undefined;
      let message = '';

      try {
        const completion = await callAiProvider(
          {
            provider: stored.provider,
            baseUrl: stored.baseUrl,
            model: stored.model,
            apiKey,
            systemPrompt: ICON_SYSTEM_PROMPT,
            userPrompt:
              '请返回一个极简加号（plus）单色 24x24 SVG 图标，严格按 {"candidates":[{"name":"plus","svg":"<svg ...>"}]} JSON 格式输出。',
            timeoutMs: 30_000,
          },
          fetchFn,
        );
        connected = true;

        const parsed = parseCandidatesFromModelOutput(completion.text);
        if (parsed.length === 0) {
          message = '服务连接成功，但模型未按约定 JSON 格式返回 SVG 候选';
        } else {
          try {
            const validated = validateAndRepairAiSvg(parsed[0]!.svg);
            svgCompliant = true;
            sampleSvg = validated.svg;
            message = '连接成功，返回的单色 SVG 已通过结构、安全与字体兼容性校验';
          } catch (svgErr) {
            const reason = svgErr instanceof Error ? svgErr.message : 'SVG 校验未通过';
            message = `服务连接成功，但返回图形不合规：${reason}`;
          }
        }
      } catch (err) {
        connected = false;
        const rawMsg = err instanceof Error ? err.message : '连接测试失败';
        message = redactSecretFromText(rawMsg, apiKey);
      }

      const ok = connected && svgCompliant;
      const next: StoredAiConfig = {
        ...stored,
        enabled: ok ? stored.enabled : false,
        lastTestStatus: ok ? 'passed' : 'failed',
        lastTestedAt: testedAt,
        lastTestMessage: message,
        updatedAt: testedAt,
      };
      saveStored(next);

      return {
        config: toSummary(next),
        result: {
          connected,
          svgCompliant,
          ok,
          message,
          sampleSvg,
          testedAt,
        },
      };
    },

    toggleAdminConfig(input: AiConfigToggleInput): AiConfigSummary {
      const stored = loadStored();
      if (input.enabled && stored.lastTestStatus !== 'passed') {
        throw new AppError(
          400,
          ERROR_CODES.AI_NOT_TESTED,
          '请先执行「测试连接」并确认返回合规 SVG 后再启用服务',
        );
      }
      const next: StoredAiConfig = {
        ...stored,
        enabled: input.enabled,
        updatedAt: Date.now(),
      };
      saveStored(next);
      return toSummary(next);
    },

    getPublicStatus(): AiStatusResponse {
      const stored = loadStored();
      return {
        enabled: stored.enabled && stored.lastTestStatus === 'passed',
        reasoningEfforts: supportedEfforts(stored),
        mode: stored.mode,
        provider: stored.provider,
        model: stored.model,
      };
    },

    async generateCandidates(
      input: AiGenerateInput,
      signal = new AbortController().signal,
      emit?: (event: AiGenerationEvent) => void,
    ): Promise<AiGenerateResponse> {
      const { stored, apiKey } = ensureReadyConfig();

      if (input.reasoningEffort && !supportedEfforts(stored).includes(input.reasoningEffort)) {
        throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '当前模型不支持该推理强度，请重新选择');
      }

      if (isOffTopicIconPrompt(input.prompt)) {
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
        if (refRow) {
          referenceSvg =
            refRow.mode === 'font' && refRow.monochromeSvg
              ? refRow.monochromeSvg
              : refRow.originalSvg;
        }
      }

      const count = Math.min(4, Math.max(1, input.count ?? 4));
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
          if (redactSecretFromText(raw.svg, apiKey) !== raw.svg) throw new Error('候选包含敏感内容');
          const validated = validateAndRepairAiSvg(raw.svg);
          const name = /[<>]/.test(raw.name) || redactSecretFromText(raw.name, apiKey) !== raw.name
            ? `方案 ${candidates.length + 1}`
            : raw.name;
          const suggested =
            suggestSlugFromFileName(name) ||
            suggestSlugFromFileName(input.prompt) ||
            `ai-icon-${candidates.length + 1}`;
          candidate = {
            id: createUlid(),
            name,
            suggestedSlug: suggested,
            svg: validated.svg,
            pathLength: validated.pathLength,
            repaired: validated.repaired,
          };
        } catch {
          rejectedReasons.push('候选 SVG 校验未通过');
          emit?.({ type: 'rejected' });
          return;
        }
        candidates.push(candidate);
        emit?.({ type: 'candidate', candidate });
      }

      let received: number;
      let connected = false;
      try {
        signal.throwIfAborted();
        if (emit) {
          emit({ type: 'started' });
          const stream = candidateStream(count, emit, accept);
          await streamAiProvider(request, () => {
            connected = true;
            emit({ type: 'connected' });
          }, stream.push, fetchFn);
          received = stream.finish();
        } else {
          const result = await callAiProvider(request, fetchFn);
          const raw = parseCandidatesFromModelOutput(result.text).slice(0, count);
          raw.forEach(accept);
          received = raw.length;
        }
      } catch (error) {
        if (error instanceof AiStreamInterrupted || (connected && error instanceof TypeError)) {
          throw new AiStreamInterrupted();
        }
        throw new AppError(502, ERROR_CODES.AI_PROVIDER_ERROR, 'AI 生成请求失败，请检查服务配置或稍后重试');
      }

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

    async editRegion(input: AiEditRegionInput): Promise<AiEditRegionResponse> {
      const { stored, apiKey } = ensureReadyConfig();

      if (isOffTopicIconPrompt(input.prompt)) {
        throw new AppError(
          400,
          ERROR_CODES.AI_INVALID_REQUEST,
          '局部修改仅支持描述图标图形改动，请输入具体的局部视觉修改要求',
        );
      }

      let baseValidated;
      try {
        baseValidated = validateAndRepairAiSvg(input.svg);
      } catch (err) {
        throw new AppError(
          400,
          ERROR_CODES.AI_SVG_INVALID,
          err instanceof Error ? err.message : '当前画板 SVG 不合法',
        );
      }

      const { x, y, width, height } = input.selection;
      const userPrompt = [
        '当前 24x24 单色 SVG 原稿如下：',
        baseValidated.svg,
        `用户框选了局部区域：x=${x.toFixed(2)}, y=${y.toFixed(2)}, width=${width.toFixed(2)}, height=${height.toFixed(2)}（覆盖范围 x∈[${x.toFixed(2)}, ${(x + width).toFixed(2)}], y∈[${y.toFixed(2)}, ${(y + height).toFixed(2)}]）。`,
        `局部修改指令：${input.prompt}`,
        '硬性要求：选区之外的所有既有 SVG 元素必须原封不动保留，严禁整图重绘或移动选区外图形；仅修改选区内的局部图形。',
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
            systemPrompt: ICON_SYSTEM_PROMPT,
            userPrompt,
          },
          fetchFn,
        );
        completionText = res.text;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '调用 AI 局部修改服务失败';
        throw new AppError(502, ERROR_CODES.AI_PROVIDER_ERROR, redactSecretFromText(msg, apiKey));
      }

      const parsedList = parseCandidatesFromModelOutput(completionText);
      if (parsedList.length === 0) {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          '模型未返回合法的局部修改 SVG，已保留原稿，请重试或调整框选范围',
        );
      }

      let editedValidated;
      try {
        editedValidated = validateAndRepairAiSvg(parsedList[0]!.svg);
      } catch (err) {
        throw new AppError(
          422,
          ERROR_CODES.AI_SVG_INVALID,
          err instanceof Error ? err.message : '局部修改结果未通过安全或单色校验，已保留原稿',
        );
      }

      const integrity = verifyRegionEditIntegrity(
        baseValidated.svg,
        editedValidated.svg,
        input.selection,
      );
      if (!integrity.ok) {
        throw new AppError(
          422,
          ERROR_CODES.AI_REGION_VIOLATION,
          integrity.reason ?? '局部修改越界，已保留原稿并请重新框选',
        );
      }

      let summary = '已完成选区局部修改，请对比确认';
      try {
        const rawJson = JSON.parse(completionText) as { summary?: unknown };
        if (typeof rawJson.summary === 'string' && rawJson.summary.trim()) {
          summary = rawJson.summary.trim().slice(0, 120);
        }
      } catch {
        void 0;
      }

      return {
        svg: editedValidated.svg,
        repaired: editedValidated.repaired,
        summary,
      };
    },
  };
}
