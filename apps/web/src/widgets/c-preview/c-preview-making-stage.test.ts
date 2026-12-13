import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeJob } from '../../testing/fake-gallery.ts';
import { A, B, C, fakePreviewStudio } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { mounted, press } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { Frame, FrameId, Job } from '@onart/contracts';

const CIRCLE = '[data-testid="preview-history"] [data-testid="ref-circle"]';
const BODY = `${CIRCLE} button.c-ref-circles__circle`;
const STAGE_IMAGE = '[data-testid="preview-image"]';
const settled = { profile: 'standard', width: 512, height: 768, steps: 25, cfg: 4, loras: [] };

/** A version made by a job of its own, and the main made by another: the card of A, B the newer. */
const NEW_FRAME = 'frm_000000000d' as FrameId;

/** A seed of the card's own request that the engine draws now, with a live preview. */
const drawing = (): Job =>
  fakeJob({
    cardId: A,
    batch: true,
    state: 'running',
    settled,
    progress: { phase: 'running', step: 5, steps: 25, preview: 2 },
  });

/**
 * The viewer over a studio that holds the card of A (the main) and B (a newer version) and the queue `jobs`: `settleTo` stands in for the
 * event stream, setting what the studio answers and asking the viewer's reads again.
 */
function world(jobs: Job[]) {
  const studio = fakePreviewStudio();
  const rows: Frame[] = [];
  const at = (id: FrameId, over: Partial<Frame>): Frame =>
    ({ ...structuredClone(studio.frames.get(id)), ...over }) as Frame;
  rows.push(
    at(A, { createdAt: '2026-10-17T10:00:00.000Z' }),
    at(B, { cardId: A, main: false, createdAt: '2026-10-17T12:00:00.000Z' }),
  );
  for (const row of rows) {
    studio.frames.set(row.id, row);
  }
  const setMain = vi.fn(() => Promise.resolve(structuredClone(rows[0])));
  const client = {
    ...studio.client,
    frames: {
      ...studio.client.frames,
      get: ({ id }: { id: FrameId }) =>
        Promise.resolve(
          structuredClone(rows.find((row) => row.id === id) ?? studio.frames.get(id)),
        ),
      versions: () => Promise.resolve(structuredClone({ cardId: A, items: rows })),
      setMain,
    },
    jobs: { ...studio.client.jobs, list: () => Promise.resolve(structuredClone(jobs)) },
  } as unknown as typeof studio.client;
  const view = mountPreview(client, null, [A, C]);
  mounted.push(view.wrapper);
  const settleTo = async (queue: Job[], landed: Frame[] = []): Promise<void> => {
    jobs.splice(0, jobs.length, ...queue);
    rows.push(...landed);
    await view.queryClient.invalidateQueries();
  };
  /** The frame `job` makes when it lands: a new version of the card, the newest. */
  const madeBy = (job: Job): Frame =>
    at(A, {
      id: NEW_FRAME,
      cardId: A,
      main: false,
      jobId: job.id,
      createdAt: '2026-10-17T14:00:00.000Z',
    });
  return { ...view, setMain, settleTo, madeBy, calls: studio.calls };
}

/** Opens the card of A from the gallery and follows the route to the frame the viewer asked for. */
async function openFromGallery(view: ReturnType<typeof world>, frameId: FrameId) {
  view.store.emit({ kind: 'open', id: A, card: true });
  await until(() => {
    expect(view.wrapper.emitted('open')).toEqual([[frameId]]);
  });
  await view.wrapper.setProps({ frameId });
}

let asked: string[];
beforeEach(() => {
  asked = [];
  let made = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      asked.push(url);
      return Promise.resolve(new Response(new Uint8Array([1]), { status: 200 }));
    }),
  );
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      decode = () => Promise.resolve();
    },
  );
  URL.createObjectURL = vi.fn(() => `blob:live-${String((made += 1))}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the viewer on a version in the making', () => {
  it('opens a card on its newest version, and moves nothing of the card’s main', async () => {
    const view = world([]);
    await openFromGallery(view, B);
    expect(view.setMain).not.toHaveBeenCalled();
  });

  it('opens a card whose request draws a seed on that seed’s live picture, with its cell ringed and its frame acts at rest', async () => {
    const job = drawing();
    const view = world([job]);
    await openFromGallery(view, B);
    await until(() => {
      expect(view.wrapper.find(STAGE_IMAGE).attributes('src')).toMatch(/^blob:/);
      expect(asked).toContain(`/jobs/${job.id}/preview?rev=2`);
    });
    const rings = view.wrapper.findAll(CIRCLE).map((circle) => circle.attributes('data-ring'));
    expect(rings.at(-1)).toBe('open');
    expect(rings.filter((ring) => ring === 'open')).toHaveLength(1);
    // a frame act is refused, its key dead
    press('Delete');
    expect(view.calls.trash).not.toHaveBeenCalled();
    expect(view.setMain).not.toHaveBeenCalled();
  });

  it('shows the drawing cell’s live picture on a press and leaves the main where it was', async () => {
    const view = world([drawing()]);
    await view.wrapper.setProps({ frameId: A });
    await until(() => {
      expect(view.wrapper.findAll(CIRCLE)).toHaveLength(3);
    });
    expect(view.wrapper.find(STAGE_IMAGE).attributes('src')).not.toMatch(/^blob:/);
    await view.wrapper.findAll(BODY).at(-1)?.trigger('click');
    await until(() => {
      expect(view.wrapper.find(STAGE_IMAGE).attributes('src')).toMatch(/^blob:/);
      expect(view.wrapper.findAll(CIRCLE).at(-1)?.attributes('data-ring')).toBe('open');
    });
    expect(view.setMain).not.toHaveBeenCalled();
  });

  it('shows the frame the job made once it lands, and the newest landed version when the job is cancelled', async () => {
    const job = drawing();
    const view = world([job]);
    await view.wrapper.setProps({ frameId: A });
    await until(() => {
      expect(view.wrapper.findAll(CIRCLE)).toHaveLength(3);
    });
    await view.wrapper.findAll(BODY).at(-1)?.trigger('click');
    await until(() => {
      expect(view.wrapper.find(STAGE_IMAGE).attributes('src')).toMatch(/^blob:/);
    });
    await view.settleTo([], [view.madeBy(job)]);
    await until(() => {
      expect(view.wrapper.emitted('open')).toEqual([[NEW_FRAME]]);
    });
    expect(view.setMain).not.toHaveBeenCalled();

    // the same press on a seed that is then cancelled: no frame comes, the newest landed version takes the stage
    const other = drawing();
    const again = world([other]);
    await again.wrapper.setProps({ frameId: A });
    await until(() => {
      expect(again.wrapper.findAll(CIRCLE)).toHaveLength(3);
    });
    await again.wrapper.findAll(BODY).at(-1)?.trigger('click');
    await again.settleTo([]);
    await until(() => {
      expect(again.wrapper.emitted('open')).toEqual([[B]]);
    });
  });

  it('leaves the stage on a landed version when a seed lands behind it', async () => {
    const job = drawing();
    const view = world([job]);
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(view.wrapper.findAll(CIRCLE)).toHaveLength(3);
    });
    await view.settleTo([], [view.madeBy(job)]);
    await until(() => {
      expect(view.wrapper.findAll(CIRCLE)).toHaveLength(3);
      expect(view.wrapper.findAll(CIRCLE).every((c) => c.find('img').exists())).toBe(true);
    });
    expect(view.wrapper.emitted('open')).toBeUndefined();
    expect(view.setMain).not.toHaveBeenCalled();
  });
});
