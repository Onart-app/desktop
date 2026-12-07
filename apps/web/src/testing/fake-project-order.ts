import { blockPlaced, placementOf } from '@onart/contracts';

import { refusal } from './fake-refusal.ts';

import type { FakeStudio } from './fake-studio.ts';
import type { Project, ProjectEntry, ProjectOrderInput } from '@onart/contracts';

let pins = 0;

/** `projects.contents` of the fake studio: the project's active frames, and the references and saved texts a test says it owns (`studio.held`); `NOT_FOUND` for an unknown project. */
function projectContents(studio: FakeStudio, input: { id: string }) {
  if (!studio.projects.some((project) => project.id === input.id)) {
    return Promise.reject(refusal({ code: 'NOT_FOUND' }));
  }
  const held = studio.held.projects[input.id];
  return Promise.resolve({
    frames: studio.countFrames(input.id),
    refs: held?.refs ?? 0,
    texts: held?.texts ?? 0,
  });
}

/**
 * `projects.order` of the fake studio: records the call in `studio.ordered`, pins or unpins the project as
 * `pinned` says, and puts it first, last or next to the anchor among the projects of its section (higher `places` first), as
 * `list` (the studio's `projects.list`) has them; `NOT_FOUND` for an unknown project.
 */
function orderProject(
  studio: FakeStudio,
  input: ProjectOrderInput,
  list: (studio: FakeStudio) => ProjectEntry[],
) {
  studio.ordered.push(input);
  const at = studio.projects.findIndex((project) => project.id === input.id);
  const project = studio.projects[at];
  if (project === undefined) {
    return Promise.reject(refusal({ code: 'NOT_FOUND' }));
  }
  const next: Project = { ...project };
  if (input.pinned) {
    pins += 1;
    next.pinnedAt = project.pinnedAt ?? new Date(Date.UTC(2026, 9, 19, 0, 0, pins)).toISOString();
  } else {
    delete next.pinnedAt;
  }
  studio.projects[at] = next;
  const section = list(studio)
    .filter((entry) => (entry.pinnedAt !== undefined) === input.pinned && entry.id !== input.id)
    .map((entry) => entry.id);
  // the moved project stands first in the rows, so an anchor that is no row leaves it first
  const placed = blockPlaced(
    [input.id, ...section],
    (id) => id === input.id,
    placementOf(input),
    (id) => id,
  );
  placed.forEach((id, index) => {
    studio.places[id] = placed.length - index;
  });
  return Promise.resolve(structuredClone(next));
}

/**
 * `projects.order` and `projects.contents` of the fake studio, over `list` (the studio's `projects.list`); `studio` is read at each call,
 * so the procedures can be built while the studio is still being made.
 */
export const projectOrderApi = (
  studio: () => FakeStudio,
  list: (studio: FakeStudio) => ProjectEntry[],
) => ({
  order: (input: ProjectOrderInput) => orderProject(studio(), input, list),
  contents: (input: { id: string }) => projectContents(studio(), input),
});
