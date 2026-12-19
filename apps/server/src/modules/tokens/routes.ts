import { createApiTokenSchema } from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { TokensService } from './service.js';

export interface TokensRoutesOptions {
  tokensService: TokensService;
}

export async function tokensRoutes(
  app: FastifyInstance,
  options: TokensRoutesOptions,
): Promise<void> {
  const { tokensService } = options;

  app.get('/api/profile/tokens', async (request) => {
    const actor = requireAuthUser(request);
    return { tokens: tokensService.listTokens(actor.id) };
  });

  app.post('/api/profile/tokens', async (request, reply) => {
    const actor = requireAuthUser(request);
    const input = parseInput(createApiTokenSchema, request.body);
    const created = tokensService.createToken(actor, input);
    return reply.code(201).send(created);
  });

  app.delete<{ Params: { id: string } }>('/api/profile/tokens/:id', async (request, reply) => {
    const actor = requireAuthUser(request);
    tokensService.revokeToken(actor.id, request.params.id);
    return reply.code(204).send();
  });
}
