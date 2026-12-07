/** `projects.contents`: what a delete for good of one project takes, over the fakes. */
import { describe, expect, it } from 'vitest';

import {
  MEMORY_PLACE,
  makeFixedClock,
  makeMemoryActivity,
  makeMemoryEventBus,
  makeMemoryProjects,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeOutputRootPolicy } from '../domain/output-root-policy.ts';
import { makeAddProject } from './add-project.ts';
import { makeProjectContents } from './project-contents.ts';

describe('projects.contents', () => {
  it('counts the active frames, the references and the saved texts of one project, and refuses an unknown one', async () => {
    const clock = makeFixedClock('2026-10-29T12:00:00.000Z');
    const projects = makeMemoryProjects();
    const workspaces = makeMemoryWorkspaces();
    const add = makeAddProject({
      workspaces,
      projects,
      ids: makeSequentialIds(),
      clock,
      bus: makeMemoryEventBus(clock),
      outputRootPolicy: makeOutputRootPolicy({ drives: ['C:'], folders: [] }),
      ...MEMORY_PLACE,
    });
    const banner = await add({ slug: 'banner', outputRoot: 'E:\\gallery\\banner' });
    const contents = makeProjectContents({
      projects,
      activity: makeMemoryActivity(new Map([[banner.id, { frames: 4 }]])),
      refs: () => 2,
      texts: () => 3,
    });

    expect(await contents({ id: banner.id })).toEqual({ frames: 4, refs: 2, texts: 3 });
    await expect(contents({ id: 'prj_zzzzzzzzzz' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
