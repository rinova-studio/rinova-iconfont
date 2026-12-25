import type { GenerationMetrics } from '../../diagnostics.js';
import { initStrokeOutline } from '@rinova/svg-engine';
import { validateAndRepairAiSvg } from './validator.js';
import {
  type AiGenerationEvent,
  ERROR_CODES,
  aiMutationSchema,
  aiConfigToggleSchema,
  aiConfigUpdateSchema,
  aiEditIconSchema,
  aiEditRegionSchema,
  aiGenerateSchema,
  aiListModelsSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../errors.js';
import { AiStreamInterrupted } from './provider.js';
import { parseInput } from '../../validation.js';
import type { AiService } from './service.js';

export interface AiRoutesOptions {
  aiService: AiService;
}

export async function aiRoutes(app: FastifyInstance, options: AiRoutesOptions): Promise<void> {
  const { aiService } = options;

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

  app.get('/api/ai/status', async () => {
    return aiService.getPublicStatus();
  });

  app.post('/api/ai/generate', async (request, reply) => {
    const input = parseInput(aiGenerateSchema, request.body);
    const stream = request.headers.accept?.includes('text/event-stream');
    const controller = new AbortController();
    const metrics: GenerationMetrics = {
      phase: 'prepare', requested: input.count ?? 1, accepted: 0, rejected: 0, frames: 0,
    };
    request.logGeneration?.('started', metrics);
    const response = reply.raw;
    if (response.destroyed) return request.logGeneration?.('client_closed', metrics);
    const disconnect = () => controller.abort();
    response.once('close', disconnect);

    // 等服务完成配置、输入检查后再发送首帧，保留原有 HTTP 错误处理。
    function send(event: AiGenerationEvent) {
      if (controller.signal.aborted || response.destroyed) return;
      if (event.type === 'connected') request.logGeneration?.('connected', metrics);
      if (!response.headersSent) {
        reply.hijack();
        response.writeHead(200, {
          'X-Request-Id': request.id,
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, no-transform',
          'X-Accel-Buffering': 'no',
          Vary: 'Accept',
        });
      }
      response.write(`data: ${JSON.stringify(event)}\n\n`);
    }

    try {
      const result = await aiService.generateCandidates(
        input,
        controller.signal,
        stream ? send : undefined,
        metrics,
      );
      request.logGeneration?.(controller.signal.aborted ? 'client_closed' : 'success', metrics);
      if (!stream) return result;
      send({
        type: 'done',
        rejectedCount: result.rejectedCount,
        ...(result.mode ? { mode: result.mode } : {}),
      });
    } catch (error) {
      if (controller.signal.aborted) return request.logGeneration?.('client_closed', metrics);
      const code =
        error instanceof AiStreamInterrupted
          ? error.reason
          : error instanceof AppError && error.code === ERROR_CODES.AI_SVG_INVALID
            ? 'invalid'
            : 'provider';
      request.logGeneration?.(metrics.phase === 'prepare' ? 'request_failed' : code, metrics);
      if (!response.headersSent) throw error;
      send({ type: 'error', code });
    } finally {
      response.off('close', disconnect);
      if (response.headersSent && !response.destroyed) response.end();
    }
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

  for (const path of ['/api/ai/edit-region', '/api/ai/edit-icon']) {
    app.post(path, async (request, reply) => {
      const input =
        path === '/api/ai/edit-region'
          ? parseInput(aiEditRegionSchema, request.body)
          : parseInput(aiEditIconSchema, request.body);
      const stream = request.headers.accept?.includes('text/event-stream');
      const controller = new AbortController();
      const metrics: GenerationMetrics = {
        phase: 'prepare',
        requested: 1,
        accepted: 0,
        rejected: 0,
        frames: 0,
      };
      const response = reply.raw;
      if (response.destroyed) return;
      const disconnect = () => controller.abort();
      response.once('close', disconnect);

      function send(event: AiGenerationEvent) {
        if (controller.signal.aborted || response.destroyed) return;
        if (!response.headersSent) {
          reply.hijack();
          response.writeHead(200, {
            'X-Request-Id': request.id,
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store, no-transform',
            'X-Accel-Buffering': 'no',
            Vary: 'Accept',
          });
        }
        response.write(`data: ${JSON.stringify(event)}\n\n`);
      }

      try {
        const result = await aiService.editRegion(
          input,
          controller.signal,
          stream ? send : undefined,
          metrics,
        );
        if (!stream) return result;
        send({
          type: 'done',
          rejectedCount: 0,
          mode: result.mode ?? 'edit',
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (!stream || !response.headersSent) throw error;
        const code =
          error instanceof AiStreamInterrupted
            ? error.reason
            : error instanceof AppError && error.code === ERROR_CODES.AI_REGION_VIOLATION
              ? 'region_violation'
              : error instanceof AppError && error.code === ERROR_CODES.AI_SVG_INVALID
                ? 'invalid'
                : 'provider';
        send({ type: 'error', code });
      } finally {
        response.off('close', disconnect);
        if (response.headersSent && !response.destroyed) response.end();
      }
    });
  }
}
