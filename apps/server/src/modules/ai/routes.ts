import {
  aiConfigToggleSchema,
  aiConfigUpdateSchema,
  aiEditRegionSchema,
  aiGenerateSchema,
  aiListModelsSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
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

  app.post('/api/ai/generate', async (request) => {
    const input = parseInput(aiGenerateSchema, request.body);
    return aiService.generateCandidates(input);
  });

  app.post('/api/ai/edit-region', async (request) => {
    const input = parseInput(aiEditRegionSchema, request.body);
    return aiService.editRegion(input);
  });
}
