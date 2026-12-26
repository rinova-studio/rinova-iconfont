import { aiCommitSchema, aiTuneSchema } from '@rinova/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { ConversationsService, ConversationTarget } from './conversations.js';

export interface AiConversationRoutesOptions {
  conversations: ConversationsService;
}

const listParams = z.object({ projectId: z.string().min(1) });
const itemParams = listParams.extend({ conversationId: z.string().min(1) });
const iconParams = itemParams.extend({ iconId: z.string().min(1) });
const base = '/api/projects/:projectId/ai-conversations';

export async function aiConversationRoutes(app: FastifyInstance, { conversations }: AiConversationRoutesOptions): Promise<void> {
  function read(request: FastifyRequest): ConversationTarget {
    const { projectId, conversationId } = parseInput(itemParams, request.params);
    return { projectId, ownerId: requireAuthUser(request).id, id: conversationId };
  }

  app.get(base, async (request) => {
    const { projectId } = parseInput(listParams, request.params);
    return { conversations: conversations.list(projectId, requireAuthUser(request).id) };
  });
  app.get(base + '/:conversationId', async (request) => conversations.detail(read(request)));
  app.post(base + '/:conversationId/archive', async (request) =>
    ({ conversation: await conversations.setArchived(read(request), true) }));
  app.post(base + '/:conversationId/unarchive', async (request) =>
    ({ conversation: await conversations.setArchived(read(request), false) }));
  app.delete(base + '/:conversationId', async (request, reply) => {
    await conversations.remove(read(request));
    return reply.code(204).send();
  });
  app.post(base + '/:conversationId/icons/:iconId/tune', async (request) => {
    const { iconId } = parseInput(iconParams, request.params);
    return conversations.tune(read(request), iconId, parseInput(aiTuneSchema, request.body));
  });
  app.post(base + '/:conversationId/commit', async (request) => {
    const { projectId, id } = read(request);
    return conversations.commit(projectId, requireAuthUser(request), id, parseInput(aiCommitSchema, request.body));
  });
}
