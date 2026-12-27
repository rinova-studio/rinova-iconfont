import { pipeUIMessageStreamToResponse, type UIMessageChunk } from 'ai';
import type { GenerationMetrics } from '../../diagnostics.js';
import { initStrokeOutline } from '@rinova/svg-engine';
import { validateAndRepairAiSvg } from './validator.js';
import {
  type AiGenerateInput,
  type AiGenerationEvent,
  ERROR_CODES,
  aiDebugStepSchema,
  aiSvgCheckSchema,
  aiMutationSchema,
  aiConfigToggleSchema,
  aiConfigUpdateSchema,
  aiEditIconSchema,
  aiEditRegionSchema,
  aiGenerateSchema,
  aiListModelsSchema,
  aiRefineSchema,
  aiTurnSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../errors.js';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { AiStreamInterrupted } from './provider.js';
import { createOutputInspector } from './debug-output.js';
import { closeProcess, createProcessLog } from './process.js';
import { parseInput } from '../../validation.js';
import { generationErrorCode, type AiService } from './service.js';
import type { TurnRunner } from './turns.js';

export interface AiRoutesOptions {
  aiService: AiService;
  turnRunner: TurnRunner;
}

export async function aiRoutes(app: FastifyInstance, options: AiRoutesOptions): Promise<void> {
  const { aiService, turnRunner } = options;

  app.get('/api/admin/ai-config/catalog', async () => aiService.getCatalog());
  app.post('/api/admin/ai-config/catalog', async (request) => {
    const { revision, change } = parseInput(aiMutationSchema, request.body);
    return aiService.mutate(revision, change);
  });

  app.get('/api/admin/ai-config', async () => {
    return { config: aiService.getAdminConfig() };
  });

  app.put('/api/admin/ai-config', async (request) => {
    const input = parseInput(aiConfigUpdateSchema, request.body);
    return { config: aiService.updateAdminConfig(input) };
  });

  app.post('/api/admin/ai-config/models', async (request) => {
    const input = parseInput(aiListModelsSchema, request.body);
    return aiService.listAdminModels(input);
  });

  app.post('/api/admin/ai-config/test', async () => {
    return aiService.testAdminConfig();
  });

  app.post('/api/admin/ai-config/toggle', async (request) => {
    const input = parseInput(aiConfigToggleSchema, request.body);
    return { config: aiService.toggleAdminConfig(input) };
  });

  app.post('/api/admin/ai-config/debug', async (request) => {
    const { enabled } = parseInput(aiConfigToggleSchema, request.body);
    aiService.setDebugEnabled(enabled);
    return { debugEnabled: enabled };
  });

  app.get('/api/ai/status', async () => {
    return aiService.getPublicStatus();
  });

  app.post('/api/ai/check-canvas', async (request) => {
    const { svg } = parseInput(aiEditRegionSchema.pick({ svg: true }), request.body);
    try {
      validateAndRepairAiSvg(svg, await initStrokeOutline(), true);
    } catch {
      throw new AppError(
        422,
        ERROR_CODES.AI_SVG_INVALID,
        '图形超出 24×24 画板或不符合安全矢量规范，请调整位置、缩放或图形。',
      );
    }
    return { ok: true };
  });

  for (const path of ['/api/ai/chat', '/api/ai/generate', '/api/ai/edit-region', '/api/ai/edit-icon']) {
    app.post(path, async (request, reply) => {
      // 带对话编号时，历史、来源和图形都由服务端从对话中读取，结果逐枚落库。只以数据流返回。
      const inConversation = !!request.body && typeof request.body === 'object' && 'conversationId' in request.body;
      const conversation = !inConversation ? undefined
        : path === '/api/ai/chat' ? { kind: 'send' as const, input: parseInput(aiTurnSchema, request.body) }
        : path === '/api/ai/edit-region' ? { kind: 'refine' as const, input: parseInput(aiRefineSchema, request.body) }
        : undefined;
      const input = conversation ? conversation.input
        : path === '/api/ai/edit-region' ? parseInput(aiEditRegionSchema, request.body)
        : path === '/api/ai/edit-icon' ? parseInput(aiEditIconSchema, request.body)
        : parseInput(aiGenerateSchema, request.body);
      const streaming = !!conversation || request.headers.accept?.includes('text/event-stream');
      const controller = new AbortController();
      const { signal } = controller;
      const metrics: GenerationMetrics = {
        phase: 'prepare', requested: 0, modelCalls: 0, generationCalls: 0,
        accepted: 0, rejected: 0, frames: 0,
      };
      request.logGeneration?.('started', metrics);
      const response = reply.raw;
      if (response.destroyed) return request.logGeneration?.('client_closed', metrics);
      const disconnect = () => controller.abort();
      response.once('close', disconnect);

      // 首个业务事件之前保留 Fastify 的鉴权、参数和配置 HTTP 错误。
      let writer: ReadableStreamDefaultController<UIMessageChunk> | undefined;
      let piping: Promise<void> | undefined;
      let text = '';
      // 正文可能被后来的思考或工具记录隔开，隔开后另起一段，保持实际先后。
      let textParts = 0;
      let textId: string | undefined;
      const shown = new Set<string>();
      function endText() {
        if (textId) writer!.enqueue({ type: 'text-end', id: textId });
        textId = undefined;
      }
      function open() {
        const stream = new ReadableStream<UIMessageChunk>({ start(c) { writer = c; } });
        reply.hijack();
        piping = pipeUIMessageStreamToResponse({
          response, stream, headers: {
            'X-Request-Id': request.id, 'Cache-Control': 'no-store, no-transform',
            'X-Accel-Buffering': 'no', Vary: 'Accept',
          },
        }).catch(disconnect);
        writer!.enqueue({ type: 'start', messageId: request.id });
      }
      // 模型思考时可能很久没有内容。定时发一行注释，避免代理因空闲断开，白白丢掉已经产生的用量。
      const beat = streaming ? setInterval(() => {
        if (signal.aborted || response.destroyed) return;
        if (!writer) open();
        if (response.headersSent) response.write(':\n\n');
      }, 15_000) : undefined;
      function send(event: AiGenerationEvent) {
        if (signal.aborted || response.destroyed) return;
        // 过程记录已带上同一份公开说明，不再重复发送。
        if (event.type === 'reasoning' && metrics.process) return;
        if (!writer) open();
        if (event.type === 'connected') request.logGeneration?.('connected', metrics);
        if (event.type === 'reply') {
          if (!event.text.startsWith(text)) {
            metrics.recovery = undefined;
            metrics.issue = 'prefix';
            metrics.field = 'reply';
            throw new AiStreamInterrupted('format');
          }
          if (event.text === text) return;
          if (!textId) {
            textId = textParts++ ? 'reply-' + textParts : 'reply';
            writer!.enqueue({ type: 'text-start', id: textId });
          }
          writer!.enqueue({ type: 'text-delta', id: textId, delta: event.text.slice(text.length) });
          text = event.text;
        } else if (event.type === 'error' || event.type === 'done') {
          endText();
          writer!.enqueue(event.type === 'error' ? { type: 'error', errorText: event.code } :
            { type: 'finish', finishReason: 'stop', messageMetadata: event });
        } else {
          if (event.type === 'process' && !shown.has(event.process.id)) {
            shown.add(event.process.id);
            // 代码块还没写完时不拆开，否则两段都无法正常显示。
            if ((text.match(/^\s*(?:```|~~~)/gm)?.length ?? 0) % 2 === 0) endText();
          }
          const id = event.type === 'candidate' ? event.candidate.id :
            event.type === 'process' ? 'process-' + event.process.id :
            event.type === 'reasoning' || event.type === 'concept' ? event.type : undefined;
          const transient = event.type.startsWith('debug') || ['usage', 'memory', 'progress', 'compressing', 'sync'].includes(event.type);
          writer!.enqueue({ type: 'data-rinova', id, data: event, transient: transient || undefined });
        }
      }

      let blocked: import('@rinova/shared').AiDebugStep | undefined;
      const prechecks: import('@rinova/shared').AiSvgCheck[] = [];
      // 只在本次已授权的工作台流内发送，绝不按请求编号查询其他会话。
      if (conversation || (streaming && 'memory' in input && input.memory)) {
        metrics.usage = usage => send({ type: 'usage', usage });
        metrics.progress = (elapsed, writing) => send({ type: 'progress', elapsed, writing });
      }
      if (streaming && 'process' in input && input.process) metrics.process = createProcessLog(process => send({ type: 'process', process }));
      if (streaming && input.debug && aiService.isDebugEnabled()) {
        const start = performance.now();
        if (input.debugOutput) {
          metrics.inspect = createOutputInspector(output => send({ type: 'debug-output', output }),
            request => send({ type: 'debug-request', request }));
        }
        metrics.check = check => {
          const safe = aiSvgCheckSchema.safeParse(check);
          if (!safe.success) return;
          if (writer) send({ type: 'debug-check', check: safe.data });
          else prechecks.push(safe.data);
        };
        metrics.report = phase => {
          if (signal.aborted) return;
          if (writer) for (const check of prechecks.splice(0)) send({ type: 'debug-check', check });
          const m = metrics;
          if (phase === 'summary' || phase === 'recheck' || phase === 'decision' || phase === 'validate' || phase === 'result') {
            m.inspect?.flush(m.position);
          }
          const step = aiDebugStepSchema.safeParse({
            phase, at: Math.round(performance.now() - start), task: m.task, protocol: m.protocol,
            estimatedInput: m.estimatedInput, estimatedBody: m.estimatedBody, estimatedReasoning: m.estimatedReasoning,
            outputLimit: m.outputLimit, contextLimit: m.contextLimit, sharedBudget: m.sharedBudget,
            sharedAssumed: m.sharedAssumed, retained: m.retained, firstTextMs: m.firstTextMs,
            idleLimit: m.idleLimit, progressCount: m.progressCount, lastProgress: m.lastProgress,
            summaryFailure: m.summaryFailure, cost: m.cost, currency: m.currency, compression: m.compression, through: m.through, recovery: m.recovery,
            limitSource: m.limitSource, evidence: m.evidence, textOffset: m.textOffset, target: m.target,
            duration: m.callStart === undefined ? undefined : Math.round(performance.now() - m.callStart),
            modelCalls: m.modelCalls, generationCalls: m.generationCalls, requested: m.requested,
            callFrames: m.callFrames, publicFrames: m.publicFrames, publicChars: m.publicChars, terminal: m.terminal,
            accepted: m.accepted, rejected: m.rejected, frames: m.frames, upstreamStatus: m.upstreamStatus,
            cacheRead: m.cacheRead, cacheWrite: m.cacheWrite, noCache: m.noCache,
            budget: m.budget, inputTokens: m.inputTokens, outputTokens: m.outputTokens,
            reasoningTokens: m.reasoningTokens, stop: m.stop, action: m.action, encoding: m.encoding,
            topicReview: m.topicReview, topic: m.topic, sourceReview: m.sourceReview, quantity: m.quantity, count: m.count, firstIssue: m.firstIssue, issue: m.issue, field: m.field, position: m.position, index: m.index,
          });
          if (!step.success) return;
          if (writer) send({ type: 'debug', step: step.data });
          else blocked = step.data;
        };
      }
      try {
        const emit = streaming ? send : undefined;
        const turn = { signal, emit: send, metrics };
        const result = conversation?.kind === 'send' ? await turnRunner.send(requireAuthUser(request), conversation.input, turn)
          : conversation ? await turnRunner.refine(requireAuthUser(request), conversation.input, turn)
          : 'svg' in input ? await aiService.editRegion(input, signal, emit, metrics)
          : await aiService.generateCandidates(input as AiGenerateInput, signal, emit, metrics);
        if (signal.aborted) return request.logGeneration?.('client_closed', metrics);
        const incomplete = 'missingCount' in result && !!result.missingCount;
        metrics.report?.('result');
        request.logGeneration?.(incomplete ? 'incomplete' : 'success', metrics);
        if (!streaming) return result;
        if (incomplete) send({ type: 'error', code: 'incomplete' });
        else send({ type: 'done', mode: result.mode,
          rejectedCount: 'rejectedCount' in result ? result.rejectedCount : 0 });
      } catch (error) {
        if (signal.aborted) return request.logGeneration?.('client_closed', metrics);
        const code = generationErrorCode(error);
        if (code === 'format' && !metrics.issue) metrics.issue = 'frame';
        if (code === 'region_violation') metrics.issue = 'region';
        if (code === 'invalid' && !metrics.issue) metrics.issue = 'svg_check';
        // 对话在写回结果之前已经收尾。
        if (writer && !conversation) closeProcess(metrics, error);
        metrics.report?.('result');
        request.logGeneration?.(writer ? code : 'request_failed', metrics);
        if (!writer && blocked && error instanceof AppError) {
          reply.header('Cache-Control', 'no-store');
          throw new AppError(error.statusCode, error.code, error.message, {
            ...(error instanceof AiStreamInterrupted ? { reason: error.reason } : {}),
            debug: blocked, checks: prechecks,
          });
        }
        if (!writer) throw error;
        send({ type: 'error', code });
      } finally {
        clearInterval(beat);
        if (!signal.aborted) writer?.close();
        await piping;
        response.off('close', disconnect);
      }
    });
  }
}
