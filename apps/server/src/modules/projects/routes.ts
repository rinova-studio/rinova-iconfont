import {
  createProjectSchema,
  deleteProjectSchema,
  fontConfigSchema,
  homeGalleryQuerySchema,
  listProjectsQuerySchema,
  updateProjectSchema,
} from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import { parseInput } from '../../validation.js';
import type { HomeGalleryService } from './home-gallery.js';
import type { ProjectsService } from './service.js';

export interface ProjectsRoutesOptions {
  projectsService: ProjectsService;
  homeGalleryService?: HomeGalleryService;
}

export async function projectsRoutes(
  app: FastifyInstance,
  options: ProjectsRoutesOptions,
): Promise<void> {
  const { projectsService, homeGalleryService } = options;

  if (homeGalleryService) {
    app.get('/api/home/gallery', async (request) => {
      const query = parseInput(homeGalleryQuerySchema, request.query);
      return homeGalleryService.queryGallery(query);
    });
  }

  app.get('/api/projects', async (request) => {
    const query = parseInput(listProjectsQuerySchema, request.query);
    return { projects: projectsService.listProjects(query) };
  });

  app.post('/api/projects', async (request, reply) => {
    const actor = requireAuthUser(request);
    const input = parseInput(createProjectSchema, request.body);
    const project = projectsService.createProject(actor, input);
    return reply.code(201).send({ project });
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id', async (request) => {
    return { project: projectsService.getProject(request.params.id) };
  });

  app.patch<{ Params: { id: string } }>('/api/projects/:id', async (request) => {
    const input = parseInput(updateProjectSchema, request.body);
    return { project: projectsService.renameProject(request.params.id, input) };
  });

  app.put<{ Params: { id: string } }>('/api/projects/:id/font-config', async (request) => {
    const actor = requireAuthUser(request);
    const input = parseInput(fontConfigSchema, request.body);
    return { project: projectsService.updateFontConfig(request.params.id, actor, input) };
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/archive', async (request) => {
    const actor = requireAuthUser(request);
    return { project: projectsService.archiveProject(request.params.id, actor) };
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/unarchive', async (request) => {
    const actor = requireAuthUser(request);
    return { project: projectsService.unarchiveProject(request.params.id, actor) };
  });

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (request, reply) => {
    const actor = requireAuthUser(request);
    const input = parseInput(deleteProjectSchema, request.body ?? {});
    projectsService.deleteProject(request.params.id, actor, input);
    return reply.code(204).send();
  });
}
