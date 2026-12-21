import {
  type AiGenerationEvent,
  ERROR_CODES,
  aiConfigToggleSchema,
  aiConfigUpdateSchema,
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
    const response = reply.raw;
    if (response.destroyed) return;
    const disconnect = () => controller.abort();
    response.once('close', disconnect);

    // 等服务完成配置、输入检查后再发送首帧，保留原有 HTTP 错误处理。
    function send(event: AiGenerationEvent) {
      if (controller.signal.aborted || response.destroyed) return;
      if (!response.headersSent) {
        reply.hijack();
        response.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, no-transform',
          'X-Accel-Buffering': 'no',
          Vary: 'Accept',
        });
      }
      response.write(`data: ${JSON.stringify(event)}\n\n`);
    }

    try {
      const result = await aiService.generateCandidates(input, controller.signal, stream ? send : undefined);
      if (!stream) return result;
      send({ type: 'done', rejectedCount: result.rejectedCount });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (!response.headersSent) throw error;
      const code = error instanceof AiStreamInterrupted ? 'interrupted'
        : error instanceof AppError && error.code === ERROR_CODES.AI_SVG_INVALID ? 'invalid'
        : 'provider';
      send({ type: 'error', code });
    } finally {
      response.off('close', disconnect);
      if (response.headersSent && !response.destroyed) response.end();
    }
  });

  app.post('/api/ai/edit-region', async (request) => {
    const input = parseInput(aiEditRegionSchema, request.body);
    return aiService.editRegion(input);
  });
}
