import type { CreateProjectInput, ProjectSummary } from '@rinova/shared';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { ApiError } from '../api/client';
import { projectsApi } from '../api/projects';

export const useProjectsStore = defineStore('projects', () => {
  const projects = ref<ProjectSummary[]>([]);
  const loading = ref(false);
  const error = ref('');
  const loaded = ref(false);
  const currentProject = ref<ProjectSummary | null>(null);

  let requestSeq = 0;

  async function fetchProjects(query = ''): Promise<void> {
    const seq = requestSeq + 1;
    requestSeq = seq;
    loading.value = true;
    error.value = '';
    try {
      const response = await projectsApi.list(query);
      if (seq === requestSeq) {
        projects.value = response.projects;
        loaded.value = true;
      }
    } catch (caught) {
      if (seq === requestSeq) {
        error.value = caught instanceof ApiError ? caught.message : '加载项目列表失败';
      }
    } finally {
      if (seq === requestSeq) {
        loading.value = false;
      }
    }
  }

  async function fetchProject(projectId: string): Promise<ProjectSummary> {
    const response = await projectsApi.get(projectId);
    currentProject.value = response.project;
    return response.project;
  }

  async function createProject(input: CreateProjectInput): Promise<ProjectSummary> {
    const response = await projectsApi.create(input);
    return response.project;
  }

  async function renameProject(projectId: string, input: { name: string }): Promise<ProjectSummary> {
    const response = await projectsApi.rename(projectId, input);
    const index = projects.value.findIndex((project) => project.id === projectId);
    if (index >= 0) {
      projects.value[index] = response.project;
    }
    if (currentProject.value?.id === projectId) {
      currentProject.value = response.project;
    }
    return response.project;
  }

  function setCurrentProject(project: ProjectSummary | null): void {
    currentProject.value = project;
  }

  function syncProject(project: ProjectSummary): void {
    const index = projects.value.findIndex((item) => item.id === project.id);
    if (index >= 0) {
      projects.value[index] = project;
    }
    if (currentProject.value?.id === project.id) {
      currentProject.value = project;
    }
  }

  return {
    projects,
    loading,
    error,
    loaded,
    currentProject,
    fetchProjects,
    fetchProject,
    createProject,
    renameProject,
    setCurrentProject,
    syncProject,
  };
});
