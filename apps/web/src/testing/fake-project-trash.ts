import { freeName } from '@onart/contracts';

import { ensureFakeProject } from './fake-default-project.ts';
import { refusal } from './fake-refusal.ts';

import type { FakeStudio } from './fake-studio.ts';

/** `projects.delete`: records the call, waits for `deleteGate`; a plain delete sends the project to the trash, `purge` or `ifEmpty` drops it and its frames and answers the counts. */
export const deleteProject = async (
  studio: FakeStudio,
  input: { id: string; ifEmpty?: true; purge?: true },
) => {
  studio.deleted.push(input);
  const refused = studio.refuseNext.delete;
  studio.refuseNext.delete = undefined;
  if (refused !== undefined) {
    throw refusal(refused);
  }
  if (input.ifEmpty === true && studio.frames.some((frame) => frame.projectId === input.id)) {
    throw refusal({ code: 'CONFLICT', reason: 'not-empty' });
  }
  await studio.deleteGate;
  const workspaceId = studio.projects.find((project) => project.id === input.id)?.workspaceId;
  const done =
    input.purge !== true && input.ifEmpty !== true
      ? trashProject(studio, input.id)
      : purgeProject(studio, input.id);
  // the last project of a workspace leaves an empty one behind
  if (workspaceId !== undefined) {
    ensureFakeProject(studio, workspaceId);
  }
  return done;
};

/** `projects.delete` with `purge` or `ifEmpty` of the fake studio: the project and its frames go, the answer counts them. */
function purgeProject(studio: FakeStudio, id: string) {
  const frames = studio.frames.filter((frame) => frame.projectId === id).length;
  studio.projects = studio.projects.filter((project) => project.id !== id);
  studio.frames = studio.frames.filter((frame) => frame.projectId !== id);
  studio.onDelete?.(id);
  return { id, frames, assets: 0 };
}

/**
 * `projects.delete` without `purge` of the fake studio: the project leaves `projects` for `trashedProjects` and the
 * answer names the ids of its frames as `trashed`; the frames themselves stay in `frames` (the gallery fakes own their status).
 */
function trashProject(studio: FakeStudio, id: string) {
  const project = studio.projects.find((one) => one.id === id);
  if (project !== undefined) {
    studio.trashedProjects.push(project);
    studio.projects = studio.projects.filter((one) => one.id !== id);
  }
  const trashed = studio.frames.flatMap((frame) =>
    frame.projectId === id && frame.id !== undefined ? [frame.id] : [],
  );
  return { id, frames: 0, assets: 0, trashed };
}

/** `projects.undelete` of the fake studio: records the call and brings the project in `trashedProjects` back; `NOT_FOUND` for any other. */
export function undeleteProject(studio: FakeStudio, input: { id: string }) {
  studio.undeleted.push(input);
  const project = studio.trashedProjects.find((one) => one.id === input.id);
  if (project === undefined) {
    return Promise.reject(refusal({ code: 'NOT_FOUND' }));
  }
  studio.trashedProjects = studio.trashedProjects.filter((one) => one.id !== input.id);
  // a name taken since is never refused: the project returns under the first free one, as the studio does
  const back = {
    ...project,
    name: freeName(
      studio.projects.map((one) => one.name),
      project.name,
    ),
  };
  studio.projects = [...studio.projects, back];
  return Promise.resolve(structuredClone(back));
}
