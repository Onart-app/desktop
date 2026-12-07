import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { turnFor } from '../testing/agent-feed.ts';
import { fakeFrame, fakeId, fakeJob, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need, stubScrollArea } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

// A running job is visible in the tiles view and, as the user met it, not in the rows view.
const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** Switches the view to rows once the gallery has drawn its toolbar. */
const toRows = async (root: HTMLElement): Promise<void> => {
  await until(() => {
    expect(
      root.querySelector(`[aria-label="${w().web.widgets.cGallery.view.showRows}"]`),
    ).not.toBeNull();
  });
  click(need(root, '[aria-label="Показати рядами"]'));
};

const pendingIn = (root: HTMLElement): number => root.querySelectorAll('.c-gallery-pending').length;

describe('a running job in the rows view', () => {
  // An agent queued 30 requests at once: `turns.list` gives the 20 newest, the oldest request is the one that runs.
  // The tiles view draws it (it reads `jobs.list` alone); the rows view finds its request in no loaded page.
  const agentQueue = async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const frames = Array.from({ length: 30 }, (_, i) =>
      fakeFrame({ projectId: project, turnId: fakeId('trn', 100 + i) }),
    );
    const mine = fakeFrame({ projectId: project, turnId: fakeId('trn', 99) });
    gallery.frames = [mine, ...frames];
    // newest first: the user's own request, then the agent's; the last frame belongs to the oldest request
    gallery.turns = [turnFor([mine]), ...frames.map((frame) => turnFor([frame], 'agent:claude'))];
    const oldest = frames.at(-1);
    gallery.jobs = [
      fakeJob({
        projectId: project,
        turnId: oldest?.turnId,
        author: 'agent:claude',
        createdAt: '2026-10-10T08:00:00.000Z',
        state: 'running',
        progress: { phase: 'running', step: 5, steps: 20 },
      }),
    ];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    return { gallery, ...one };
  };

  // An agent queued 31 requests at once, the oldest runs: its request is on the second page of `turns.list`. The group
  // built from the job is the view's business (`sections.test.ts`); the author filter is what decides here whether the job counts.
  it('draws no group for the job when the author filter leaves its author out', async () => {
    localStorage.setItem('onart.gallery', JSON.stringify({ author: 'user', grouped: true }));
    const { gallery, root } = await agentQueue();
    await until(() => {
      expect(gallery.calls.turnsList).toContainEqual({
        projectId: gallery.studio.projects[0]?.id,
        author: 'user',
        limit: 20,
      });
      expect(root.querySelectorAll('.c-gallery-group-head').length).toBeGreaterThan(0);
    });
    expect(pendingIn(root)).toBe(0);
  });

  // «Збільшити» / the cut-out: a post-processing job has a turn of its own, which `turns.list` does not list, and the
  // `cardId` of the card it makes a version of.
  const postprocess = async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const frame = fakeFrame({ projectId: project, turnId: fakeId('trn', 100) });
    gallery.frames = [frame];
    gallery.turns = [turnFor([frame])];
    gallery.jobs = [
      fakeJob({
        projectId: project,
        turnId: fakeId('trn', 555),
        mode: 'upscale-2048',
        sourceFrameId: frame.id,
        cardId: frame.id,
        state: 'running',
        progress: { phase: 'running', step: 1, steps: 4 },
      }),
    ];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    return { gallery, ...one };
  };

  // The frames page holds an old frame whose request `turns.list` has not reached: the tiles view has its tile, the rows view none.
  it('draws the work of an upscale on a card beyond the loaded turns in both views', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const recent = fakeFrame({ projectId: project, turnId: fakeId('trn', 100) });
    const old = fakeFrame({ projectId: project, turnId: fakeId('trn', 101) });
    gallery.frames = [recent, old];
    gallery.turns = [turnFor([recent])];
    gallery.jobs = [
      fakeJob({
        projectId: project,
        turnId: fakeId('trn', 555),
        mode: 'upscale-2048',
        sourceFrameId: old.id,
        cardId: old.id,
        state: 'running',
        progress: { phase: 'running', step: 1, steps: 4 },
      }),
    ];
    const { root } = await mountGallery(gallery.studio, `/p/${project}`).then((one) => {
      mounted.push(one);
      return one;
    });
    await until(() => {
      expect(root.querySelectorAll('[data-testid="work"]')).toHaveLength(1);
    });
    expect(pendingIn(root)).toBe(0);
    await toRows(root);
    await until(() => {
      expect(pendingIn(root)).toBe(1);
    });
  });

  it('draws the work of a post-processing job on its card in the rows view', async () => {
    const { root } = await postprocess();
    await toRows(root);
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(1);
    });
    await until(() => {
      expect(root.querySelectorAll('[data-testid="work"]')).toHaveLength(1);
    });
  });
});
