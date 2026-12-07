/** The folder check of `projects.list`: which roots are gone, how often the disk is asked, how long the list waits. */
import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeManualTimers,
  makeMemoryActivity,
  makeMemoryProjects,
  makeMemoryWorkspaces,
} from '../../testing/index.ts';
import { buildProject } from '../domain/project.ts';
import {
  FOLDER_CHECK_TTL_MS,
  FOLDER_PROBES_AT_ONCE,
  FOLDER_WAIT_MS,
  makeFolderCheck,
  makeFolderGone,
} from './folder-check.ts';
import { makeListProjects } from './list-projects.ts';

import type { ProjectId } from '@onart/contracts';

/** A probe the test answers by hand: `answer(path, value)` settles every pending ask of that path. */
const handProbe = () => {
  const asked: string[] = [];
  const waiting = new Map<string, ((present: boolean) => void)[]>();
  return {
    asked,
    probe: (path: string): Promise<boolean> => {
      asked.push(path);
      return new Promise((resolve) => {
        waiting.set(path, [...(waiting.get(path) ?? []), resolve]);
      });
    },
    answer: (path: string, present: boolean): void => {
      for (const resolve of waiting.get(path) ?? []) {
        resolve(present);
      }
      waiting.delete(path);
    },
  };
};

const setup = () => {
  const hand = handProbe();
  const clock = makeFixedClock('2026-11-04T09:00:00.000Z');
  const timers = makeManualTimers();
  return { hand, clock, timers, check: makeFolderCheck({ probe: hand.probe, clock, timers }) };
};

describe('makeFolderCheck', () => {
  it('names the roots the disk says are gone, one probe per distinct root', async () => {
    const { hand, check } = setup();
    const done = check(['E:\\a', 'E:\\b', 'E:\\b']);
    hand.answer('E:\\a', true);
    hand.answer('E:\\b', false);
    expect([...(await done)]).toEqual(['E:\\b']);
    expect(hand.asked).toEqual(['E:\\a', 'E:\\b']);
  });

  it('does not ask a disk again inside the window, whatever it answered, and asks once the window ends', async () => {
    const { hand, clock, check } = setup();
    const first = check(['E:\\a', 'E:\\b']);
    hand.answer('E:\\a', true);
    hand.answer('E:\\b', false);
    await first;
    clock.set(
      new Date(Date.parse('2026-11-04T09:00:00.000Z') + FOLDER_CHECK_TTL_MS - 1).toISOString(),
    );
    expect([...(await check(['E:\\a', 'E:\\b']))]).toEqual(['E:\\b']);
    expect(hand.asked).toHaveLength(2);
    clock.set(new Date(Date.parse('2026-11-04T09:00:00.000Z') + FOLDER_CHECK_TTL_MS).toISOString());
    const later = check(['E:\\a', 'E:\\b']);
    hand.answer('E:\\a', false);
    hand.answer('E:\\b', true);
    expect([...(await later)]).toEqual(['E:\\a']);
    expect(hand.asked).toEqual(['E:\\a', 'E:\\b', 'E:\\a', 'E:\\b']);
  });

  it('gives up waiting for a slow disk: no mark for this list, the late answer serves the next', async () => {
    const { hand, timers, check } = setup();
    const slow = check(['E:\\a', 'E:\\b']);
    hand.answer('E:\\b', false);
    timers.advance(FOLDER_WAIT_MS);
    expect([...(await slow)]).toEqual(['E:\\b']);
    hand.answer('E:\\a', false);
    await Promise.resolve();
    // the slow root answered after the list left: the next list shows it, with no second probe
    expect([...(await check(['E:\\a']))]).toEqual(['E:\\a']);
    expect(hand.asked).toEqual(['E:\\a', 'E:\\b']);
  });

  it('asks again inside the window when told to, and leaves the answers it was not asked about', async () => {
    const { hand, check } = setup();
    const first = check(['E:\\a', 'E:\\b']);
    hand.answer('E:\\a', true);
    hand.answer('E:\\b', true);
    await first;

    // the folder went since: the question about it alone is put to the disk again
    const again = check(['E:\\a'], { again: true });
    expect(hand.asked).toEqual(['E:\\a', 'E:\\b', 'E:\\a']);
    hand.answer('E:\\a', false);
    expect([...(await again)]).toEqual(['E:\\a']);

    // and `b`, not named in that call, is still answered from what was kept: no second probe
    expect([...(await check(['E:\\a', 'E:\\b']))]).toEqual(['E:\\a']);
    expect(hand.asked).toEqual(['E:\\a', 'E:\\b', 'E:\\a']);
  });

  it('shares one probe between lists that overlap, and takes a probe that fails for unknown', async () => {
    const { hand, timers, check } = setup();
    const one = check(['E:\\a']);
    const two = check(['E:\\a']);
    expect(hand.asked).toEqual(['E:\\a']);
    hand.answer('E:\\a', true);
    await Promise.all([one, two]);
    let failed = 0;
    const failing = makeFolderCheck({
      probe: () => {
        failed += 1;
        return Promise.reject(new Error('EACCES'));
      },
      clock: makeFixedClock('2026-11-04T09:00:00.000Z'),
      timers,
    });
    expect([...(await failing(['E:\\x']))]).toEqual([]);
    // and a disk that gave no answer is not asked again by the next list
    await failing(['E:\\x']);
    expect(failed).toBe(1);
  });

  it('holds the probes to a few at once: a root past them is unknown until one answers', async () => {
    const { hand, timers, check } = setup();
    const roots = ['E:\\a', 'E:\\b', 'E:\\c'];
    const done = check(roots);
    expect(hand.asked).toEqual(roots.slice(0, FOLDER_PROBES_AT_ONCE));
    timers.advance(FOLDER_WAIT_MS);
    expect([...(await done)]).toEqual([]);
  });
});

describe('projects.list with the folder check', () => {
  const build = () => {
    const projects = makeMemoryProjects();
    const mk = (n: number, root: string) => {
      const project = buildProject({
        id: `prj_000000000${String(n)}` as ProjectId,
        slug: `p${String(n)}`,
        name: `p${String(n)}`,
        workspaceId: MAIN_WORKSPACE_ID,
        outputRoot: root,
        createdAt: '2026-11-01T00:00:00.000Z',
      });
      projects.insert(project);
      return project;
    };
    return { projects, mk };
  };

  it('marks a project that holds frames and whose folder is gone, and no other', async () => {
    const { projects, mk } = build();
    const lost = mk(1, 'Z:\\lost');
    mk(2, 'Z:\\never-written');
    const fine = mk(3, 'E:\\fine');
    const asked: string[][] = [];
    const list = makeListProjects({
      projects,
      workspaces: makeMemoryWorkspaces(),
      activity: makeMemoryActivity(
        new Map([
          [lost.id, { frames: 4 }],
          [fine.id, { frames: 2 }],
        ]),
      ),
      folders: (roots) => {
        asked.push([...roots]);
        return Promise.resolve(new Set(roots.filter((root) => root.startsWith('Z:'))));
      },
    });
    const out = await list();
    expect(out.map((entry) => [entry.slug, entry.folderMissing])).toEqual([
      ['p3', undefined],
      ['p2', undefined],
      ['p1', true],
    ]);
    // a project with no frame has no folder yet: it is not even asked about
    expect(asked).toEqual([['Z:\\lost', 'E:\\fine']]);
  });

  it('asks again about the project being opened before it marks the list', async () => {
    const { projects, mk } = build();
    const opened = mk(1, 'Z:\\opened');
    const other = mk(2, 'Z:\\other');
    const asked: { roots: string[]; again: boolean | undefined }[] = [];
    const list = makeListProjects({
      projects,
      workspaces: makeMemoryWorkspaces(),
      activity: makeMemoryActivity(
        new Map([
          [opened.id, { frames: 1 }],
          [other.id, { frames: 1 }],
        ]),
      ),
      folders: (roots, options) => {
        asked.push({ roots: [...roots], again: options?.again });
        return Promise.resolve(new Set<string>());
      },
    });

    await list({ recheck: opened.id });

    expect(asked).toHaveLength(2);
    expect(asked[0]).toEqual({ roots: ['Z:\\opened'], again: true });
    expect(asked[1]?.roots.toSorted()).toEqual(['Z:\\opened', 'Z:\\other']);
    expect(asked[1]?.again).toBeUndefined();
  });
});

describe('makeFolderGone', () => {
  const build = () => {
    const projects = makeMemoryProjects();
    const mk = (n: number) => {
      const project = buildProject({
        id: `prj_000000000${String(n)}` as ProjectId,
        slug: `p${String(n)}`,
        name: `p${String(n)}`,
        workspaceId: MAIN_WORKSPACE_ID,
        outputRoot: `Z:\\p${String(n)}`,
        createdAt: '2026-11-01T00:00:00.000Z',
      });
      projects.insert(project);
      return project;
    };
    const asked: { roots: string[]; again: boolean | undefined }[] = [];
    const gone = (frames: Map<ProjectId, { frames: number }>) =>
      makeFolderGone({
        folders: (roots, options) => {
          asked.push({ roots: [...roots], again: options?.again });
          return Promise.resolve(new Set(roots));
        },
        activity: makeMemoryActivity(frames),
        workspaces: makeMemoryWorkspaces(),
      });
    return { mk, asked, gone };
  };

  it('asks the disk again for a project that holds frames, and takes its answer', async () => {
    const { mk, asked, gone } = build();
    const kept = mk(1);

    await expect(gone(new Map([[kept.id, { frames: 3 }]]))(kept)).resolves.toBe(true);

    expect(asked).toEqual([{ roots: ['Z:\\p1'], again: true }]);
  });

  it('does not ask about a project with no frame: its folder is made by the first file', async () => {
    const { mk, asked, gone } = build();
    const empty = mk(1);

    await expect(gone(new Map())(empty)).resolves.toBe(false);

    expect(asked).toEqual([]);
  });
});
