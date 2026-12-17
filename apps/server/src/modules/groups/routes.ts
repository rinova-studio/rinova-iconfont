import { createGroupSchema, updateGroupSchema } from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { parseInput } from '../../validation.js';
import type { GroupsService } from './service.js';

export interface GroupsRoutesOptions {
  groupsService: GroupsService;
}

export async function groupsRoutes(
  app: FastifyInstance,
  options: GroupsRoutesOptions,
): Promise<void> {
  const { groupsService } = options;

  app.get<{ Params: { id: string } }>('/api/projects/:id/groups', async (request) => {
    return groupsService.listGroups(request.params.id);
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/groups', async (request, reply) => {
    const input = parseInput(createGroupSchema, request.body);
    const group = groupsService.createGroup(request.params.id, input);
    return reply.code(201).send({ group });
  });

  app.patch<{ Params: { id: string; groupId: string } }>(
    '/api/projects/:id/groups/:groupId',
    async (request) => {
      const input = parseInput(updateGroupSchema, request.body);
      return { group: groupsService.renameGroup(request.params.id, request.params.groupId, input) };
    },
  );

  app.delete<{ Params: { id: string; groupId: string } }>(
    '/api/projects/:id/groups/:groupId',
    async (request, reply) => {
      groupsService.deleteGroup(request.params.id, request.params.groupId);
      return reply.code(204).send();
    },
  );
}
