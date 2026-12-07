import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { formatPercent } from '../shared/lib/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { turnFor } from '../testing/agent-feed.ts';
import { fakeFrame, fakeId, fakeJob, makeFakeGallery } from '../testing/fake-gallery.ts';
import { click, mountGallery, need, stubScrollArea, tilesOf } from './gallery-harness.ts';

import type { TurnId } from '@onart/contracts';
import type { MountedGallery } from './gallery-harness.ts';
import { until } from '../testing/until.ts';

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

/** A gallery of `count` frames, opened on its project; resolves once every tile is drawn. */
const setup = async (count: number, make: (i: number) => Record<string, unknown> = () => ({})) => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, (_, i) =>
    fakeFrame({ projectId: project, ...make(i) }),
  );
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(count);
  });
  return { gallery, project, ...one };
};

describe('live updates', () => {
  it('draws a frame that arrives by event without fetching the pages again', async () => {
    const { gallery, root } = await setup(3);
    const pages = (): number =>
      gallery.calls.framesList.filter((call) => call.limit === 100).length;
    const before = pages();
    const frame = fakeFrame({ projectId: gallery.frames[0]?.projectId });

    gallery.create(frame);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(4);
    });
    expect(pages()).toBe(before);
  });

  it('moves the progress of a running job without fetching the jobs again', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [fakeFrame({ projectId: project })];
    const running = fakeJob({
      projectId: project,
      state: 'running',
      progress: { phase: 'running', step: 5, steps: 20 },
    });
    gallery.jobs = [running];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    const { root } = one;
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    const fetched = gallery.calls.jobsList;
    gallery.updateJob({ ...running, progress: { phase: 'running', step: 10, steps: 20 } });
    await until(() => {
      expect(root.querySelector('.c-gallery-pending')?.textContent).toContain(formatPercent(50));
    });
    expect(gallery.calls.jobsList).toBe(fetched);
  });

  it('says the frame of its request the queue counts: the second of four, one of them done', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const turnId = fakeId('trn', 78) as TurnId;
    gallery.jobs = [
      fakeJob({ projectId: project, turnId, state: 'running' }),
      fakeJob({ projectId: project, turnId, state: 'queued' }),
      fakeJob({ projectId: project, turnId, state: 'queued' }),
    ];
    const { status } = gallery.studio;
    gallery.studio.status = {
      ...status,
      queue: { ...status.queue, turns: [{ turnId, total: 4, done: 1, failed: 0, cancelled: 0 }] },
    };
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(one.root.querySelector('[data-testid="work"]')?.getAttribute('aria-label')).toContain(
        w().web.widgets.cGallery.pending.frame(2, 4),
      );
    });
  });

  it('stacks the jobs of one request in one tile and takes a job off it when its event says it is done', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const turnId = fakeId('trn', 77);
    const first = fakeJob({ projectId: project, turnId, state: 'running' });
    const second = fakeJob({ projectId: project, turnId, state: 'queued' });
    const third = fakeJob({ projectId: project, turnId, state: 'queued' });
    gallery.jobs = [first, second, third];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    const { root } = one;
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-pending')).toHaveLength(1);
      expect(root.querySelector('[data-testid="work"]')?.getAttribute('aria-label')).toContain(
        w().web.widgets.cGallery.pending.moreQueued(2),
      );
    });

    gallery.updateJob({ ...first, state: 'done' });
    gallery.updateJob({ ...second, state: 'running' });
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-pending')).toHaveLength(1);
      expect(root.querySelector('[data-testid="work"]')?.getAttribute('aria-label')).toContain(
        w().web.widgets.cGallery.pending.moreQueued(1),
      );
    });

    gallery.updateJob({ ...second, state: 'done' });
    gallery.updateJob({ ...third, state: 'running' });
    await until(() => {
      expect(root.querySelector('[data-testid="work"]')?.getAttribute('aria-label')).not.toContain(
        w().web.entities.frame.job.state.queued,
      );
      expect(root.querySelectorAll('.c-gallery-pending')).toHaveLength(1);
    });
  });

  it('asks for the live preview of each revision as it moves', async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        asked.push(url);
        return Promise.resolve(new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 }));
      }),
    );
    URL.createObjectURL = vi.fn(() => 'blob:live');
    URL.revokeObjectURL = vi.fn();
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [fakeFrame({ projectId: project })];
    const running = fakeJob({
      projectId: project,
      state: 'running',
      progress: { phase: 'running', step: 3, steps: 20 },
    });
    gallery.jobs = [running];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(one.root.querySelectorAll('.c-gallery-pending')).toHaveLength(1);
    });

    gallery.updateJob({
      ...running,
      progress: { phase: 'running', step: 3, steps: 20, preview: 1 },
    });
    await until(() => {
      expect(asked).toEqual([`/jobs/${running.id}/preview?rev=1`]);
    });
    gallery.updateJob({
      ...running,
      progress: { phase: 'running', step: 4, steps: 20, preview: 2 },
    });
    await until(() => {
      expect(asked).toEqual([
        `/jobs/${running.id}/preview?rev=1`,
        `/jobs/${running.id}/preview?rev=2`,
      ]);
    });
  });
});

describe('grouping by request', () => {
  it('asks the studio for the requests of the project when the view switches to rows', async () => {
    const { gallery, project, root } = await setup(4);
    gallery.turns = [
      turnFor(gallery.frames.slice(0, 2), 'agent:claude'),
      turnFor(gallery.frames.slice(2), 'user'),
    ];
    click(need(root, '[aria-label="Показати рядами"]'));
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(2);
    });
    expect(gallery.calls.turnsList).toContainEqual({ projectId: project, limit: 20 });
  });

  it('shows the tiles of a new request under its group at once, before any frame is made', async () => {
    const { gallery, project, root } = await setup(2);
    gallery.turns = [turnFor(gallery.frames)];
    click(need(root, '[aria-label="Показати рядами"]'));
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(1);
    });

    // the studio stores the request first (`turn.created`), then its jobs (`job.updated`); no frame exists yet
    const turnId = fakeId('trn', 77);
    const later = '2026-10-18T09:00:00.000Z';
    const running = fakeJob({ projectId: project, turnId, state: 'running', createdAt: later });
    const queued = fakeJob({ projectId: project, turnId, state: 'queued', createdAt: later });
    const fresh = turnFor([fakeFrame({ projectId: project, turnId })]);
    fresh.turn.createdAt = later;
    fresh.frames = [];
    fresh.jobs = [running, queued].map((job) => ({ id: job.id, state: job.state }));
    gallery.turns.unshift(fresh);
    gallery.studio.emit({
      id: 900,
      type: 'turn.created',
      at: later,
      data: { kind: 'generate', id: turnId, projectId: project },
    });
    const listed = gallery.calls.turnsList.length;
    await until(() => {
      expect(gallery.calls.turnsList.length).toBeGreaterThan(listed);
    });
    gallery.jobs = [running, queued];
    gallery.updateJob(running);
    gallery.updateJob(queued);
    // the request's two jobs are one stack
    await until(() => {
      expect(root.querySelectorAll('.c-gallery-pending')).toHaveLength(1);
    });
    expect(root.querySelectorAll('.c-gallery-group-head')).toHaveLength(2);
  });
});
