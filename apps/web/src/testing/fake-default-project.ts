import {
  DEFAULT_PROJECT_NAME,
  freeName,
  ProjectSchema,
  slugify,
  uniqueSlug,
} from '@onart/contracts';

import type { FakeStudio } from './fake-studio.ts';

let count = 0;

/**
 * The studio's rule that a normal workspace always holds a project (`makeEnsureCollection`): when `workspaceId` has none, an empty
 * «Колекція» (the first free name and slug) joins it. A workspace the fake does not know, or one that holds a project, gets nothing.
 * Answers the project made.
 */
export function ensureFakeProject(studio: FakeStudio, workspaceId: string) {
  const workspace = studio.workspaces.find((one) => one.id === workspaceId);
  if (
    workspace?.kind !== 'normal' ||
    studio.projects.some((one) => one.workspaceId === workspaceId)
  ) {
    return undefined;
  }
  count += 1;
  const name = freeName(
    studio.projects.map((one) => one.name),
    DEFAULT_PROJECT_NAME,
  );
  const slug = uniqueSlug(slugify(name), new Set(studio.projects.map((one) => one.slug)));
  const made = ProjectSchema.parse({
    id: `prj_${String(9_000_000_000 + count)}`,
    slug,
    name,
    workspaceId,
    outputRoot: { win: `E:\\out\\${slug}`, wsl: `/mnt/e/out/${slug}` },
    createdAt: '2026-10-17T10:00:00.000Z',
  });
  studio.projects = [...studio.projects, made];
  return made;
}
