import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { AiDebugStep, AiGenerationError, AiProvider, ReasoningEffort } from '@rinova/shared';

export interface GenerationMetrics {
  check?: (check: import('@rinova/shared').AiSvgCheck) => void;
  limitSource?: AiDebugStep['limitSource'];
  firstIssue?: AiDebugStep['issue'];
  firstEvidence?: AiDebugStep['evidence'];
  evidence?: AiDebugStep['evidence'];
  textOffset?: number;
  target?: number;
  sharedAssumed?: boolean;
  callStart?: number;
  idleLimit?: number;
  progressCount?: number;
  lastProgress?: number;
  cost?: number;
  currency?: AiDebugStep['currency'];
  summaryFailure?: AiGenerationError;
  // 跨调用保留本轮的分类及降级证据，不混入下一次调用的局部解析状态。
  topicReview?: AiDebugStep['topicReview'];
  topic?: AiDebugStep['topic'];
  sourceReview?: AiDebugStep['sourceReview'];
  initialAction?: AiDebugStep['action'];
  scopeReview?: 'respond' | 'unsupported';
  summaryRecord?: {
    through: number; compression: 'summary' | 'fallback'; failure?: AiGenerationError;
    issue?: AiDebugStep['issue']; position?: number;
  };
  compression?: AiDebugStep['compression'];
  through?: number;
  recovery?: AiDebugStep['recovery'];
  usage?: (value: import('@rinova/shared').AiUsage) => void;
  progress?: (elapsed: number, writing: boolean) => void;
  process?: import('./modules/ai/process.js').ProcessLog;
  inspect?: ReturnType<typeof import('./modules/ai/debug-output.js').createOutputInspector>;
  report?: (phase: AiDebugStep['phase']) => void;
  issue?: AiDebugStep['issue'];
  field?: AiDebugStep['field'];
  position?: number;
  index?: number;
  action?: AiDebugStep['action'];
  encoding?: AiDebugStep['encoding'];
  quantity?: AiDebugStep['quantity'];
  count?: number;
  phase: 'prepare' | 'connect' | 'stream' | 'parse' | 'validate';
  protocol?: AiProvider;
  effort?: ReasoningEffort | 'default';
  stop?: AiDebugStep['stop'];
  callFrames?: number;
  publicFrames?: number;
  publicChars?: number;
  terminal?: boolean;
  svgRule?: import('@rinova/shared').SvgRule;
  budget?: number;
  task?: AiDebugStep['task'];
  estimatedInput?: number;
  estimatedBody?: number;
  estimatedReasoning?: number;
  sharedBudget?: boolean;
  contextLimit?: number;
  outputLimit?: number;
  inputTokens?: number;
  cacheRead?: number;
  cacheWrite?: number;
  noCache?: number;
  reasoningTokens?: number;
  firstTextMs?: number;
  retained?: number;
  outputTokens?: number;
  upstreamStatus?: number;
  modelCalls?: number;
  generationCalls?: number;
  requested: number;
  accepted: number;
  rejected: number;
  frames: number;
}

type AuthFailure = 'missing_credentials' | 'invalid_session' | 'expired_session' |
  'invalid_token' | 'disabled_account';
type GenerationResult = AiGenerationError | 'connected' | 'started' | 'success' |
  'client_closed' | 'request_failed';

declare module 'fastify' {
  interface FastifyRequest {
    authFailure?: AuthFailure;
    logGeneration?: (result: GenerationResult, metrics: GenerationMetrics) => void;
  }
}

const stages = new Map([
  ['/api/auth/status', 'auth.status'], ['/api/auth/me', 'auth.me'],
  ['/api/auth/login', 'auth.login'], ['/api/auth/logout', 'auth.logout'],
  ['/api/auth/setup', 'auth.setup'], ['/api/ai/generate', 'ai.generate'],
  ['/api/ai/edit-icon', 'ai.edit'], ['/api/ai/edit-region', 'ai.edit'],
  ['/api/ai/chat', 'ai.generate'], ['/api/ai/status', 'ai.status'],
]);

// 单实例同步轮换，单条记录不含自由文本。写盘失败不能改变认证或生成结果。
export function registerDiagnostics(app: FastifyInstance, dataDir: string) {
  const dir = join(dataDir, 'diagnostics');
  const file = join(dir, 'events.jsonl');
  let warned = false;
  function write(record: object) {
    try {
      const line = JSON.stringify(record) + '\n';
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      if (size + Buffer.byteLength(line) > 1_048_576) renameSync(file, file + '.1');
      appendFileSync(file, line, { mode: 0o600 });
      warned = false;
    } catch {
      if (!warned) app.log.warn('无法写入本地排障记录，请检查数据目录权限和可用空间');
      warned = true;
    }
  }

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
    const stage = stages.get(request.routeOptions.url ?? '');
    if (stage !== 'ai.generate' && stage !== 'ai.edit') return;
    request.logGeneration = (result, m) => {
      write({
        time: new Date().toISOString(), requestId: request.id, stage, result,
        elapsedMs: Math.round(reply.elapsedTime), phase: m.phase, protocol: m.protocol,
        callFrames: m.callFrames, publicFrames: m.publicFrames, publicChars: m.publicChars,
        terminal: m.terminal, svgRule: m.svgRule, stop: m.stop, effort: m.effort, budget: m.budget, outputTokens: m.outputTokens,
        topicReview: m.topicReview, topic: m.topic, sourceReview: m.sourceReview, initialAction: m.initialAction, scopeReview: m.scopeReview, action: m.action, quantity: m.quantity, count: m.count,
        summaryRecord: m.summaryRecord, summaryFailure: m.summaryRecord?.failure ?? m.summaryFailure, recovery: m.recovery, progressCount: m.progressCount, lastProgress: m.lastProgress,
        firstIssue: m.firstIssue, firstEvidence: m.firstEvidence, textOffset: m.textOffset,
        limitSource: m.limitSource, evidence: m.evidence, issue: m.issue, field: m.field, position: m.position, index: m.index, encoding: m.encoding,
        modelCalls: m.modelCalls, generationCalls: m.generationCalls,
        task: m.task, estimatedInput: m.estimatedInput, estimatedBody: m.estimatedBody,
        estimatedReasoning: m.estimatedReasoning, sharedBudget: m.sharedBudget,
        contextLimit: m.contextLimit, outputLimit: m.outputLimit, retained: m.retained,
        firstTextMs: m.firstTextMs, inputTokens: m.inputTokens, reasoningTokens: m.reasoningTokens,
        upstreamStatus: m.upstreamStatus, frames: m.frames, requested: m.requested,
        accepted: m.accepted, rejected: m.rejected,
      });
      if (result !== 'started' && result !== 'connected') request.logGeneration = undefined;
    };
  });

  app.addHook('onResponse', async (request, reply) => {
    const status = reply.statusCode;
    const stage = stages.get(request.routeOptions.url ?? '');
    if ((stage === 'ai.generate' || stage === 'ai.edit') && !request.logGeneration) return;
    if ((!stage || stage === 'ai.status') && status !== 401 && status < 500) return;
    const result = request.authFailure ?? (status >= 500 ? 'service_error'
      : status === 401 ? 'unauthorized' : status >= 400 ? 'request_failed' : 'success');
    write({
      time: new Date().toISOString(), requestId: request.id,
      stage: stage ?? 'api', result, status, elapsedMs: Math.round(reply.elapsedTime),
    });
  });
}
