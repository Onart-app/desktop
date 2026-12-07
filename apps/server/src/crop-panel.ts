import { AppError } from '@onart/contracts';

import type { GetDraft, ProjectRepository } from '@onart/core';
import type { ProjectId } from '@onart/contracts';

/**
 * The parameters panel of the workspace a project belongs to, as `frames.crop` reads it when a frame has no model of its own: the
 * panel's model, prompt and style. A workspace that keeps no draft (the anonymous session's, or none written yet) has no panel.
 */
export const panelOfProject =
  (deps: { projects: Pick<ProjectRepository, 'findById'>; getDraft: GetDraft }) =>
  async (projectId: ProjectId) => {
    const project = deps.projects.findById(projectId);
    if (project === undefined) {
      return undefined;
    }
    try {
      const draft = await deps.getDraft({ workspaceId: project.workspaceId });
      return typeof draft?.modelId === 'string'
        ? { model: draft.modelId, prompt: draft.prompt ?? '', style: draft.style ?? '' }
        : undefined;
    } catch (error) {
      if (error instanceof AppError && error.code === 'CONFLICT') {
        return undefined; // the anonymous session keeps no draft: no panel to borrow from
      }
      throw error;
    }
  };
