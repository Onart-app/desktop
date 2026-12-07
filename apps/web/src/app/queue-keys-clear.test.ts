import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { click, mountGallery, need, stubScrollArea } from './gallery-harness.ts';
import { pressKey, triggerOf } from './queue-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { QueueClearResult, StoredGenerationRequest } from '@onart/contracts';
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
  localStorage.clear();
});

/** The scene mounted on its open project, with the status line drawn. */
async function open(scene = makeQueueScene()) {
  const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelector('[data-testid="queue-trigger"]')).not.toBeNull();
  });
  return { ...scene, ...one };
}

/** Opens the popover by a click on the status line and waits until its first row has focus. */
async function openPopover(root: HTMLElement): Promise<void> {
  click(triggerOf(root));
  await until(() => {
    expect(document.activeElement?.hasAttribute('data-queue-row')).toBe(true);
  });
}

/** The request a generation turn was sent with, as `queue.clear` answers it. */
const requestOf = (turn: { kind: string }): StoredGenerationRequest =>
  (turn as unknown as { request: StoredGenerationRequest }).request;

const cutout = {
  frameId: 'frm_00000000000000000000000001',
  kind: 'upscale-2048',
  author: 'user',
} as unknown as Extract<QueueClearResult['turns'][number], { kind: 'postprocess' }>['request'];

describe('the popover’s keys and «Очистити чергу»', () => {
  it('clears the queue on Shift+Del, whatever row has the focus, and the toast puts the seeds back, in order', async () => {
    const { root, queue, fox, bird } = await open();
    const studio = queue.gallery.studio;
    studio.clear.result = {
      turns: [
        {
          kind: 'generate',
          turnId: fox.turn.id,
          request: requestOf(fox.turn),
          seeds: [7, 8],
          asVersion: true,
        },
        { kind: 'postprocess', turnId: bird.turn.id, request: cutout },
        { kind: 'generate', turnId: bird.turn.id, request: requestOf(bird.turn), seeds: [9] },
      ],
    };
    const calls: string[] = [];
    const cutouts: unknown[] = [];
    const postprocess = (studio.client as unknown as { postprocess: { run: unknown } }).postprocess;
    postprocess.run = (input: unknown) => {
      calls.push('postprocess.run');
      cutouts.push(input);
      return Promise.resolve({});
    };
    const raised: unknown[] = [];
    const generate = (studio.client as unknown as { generate: { more: unknown } }).generate;
    generate.more = (input: unknown) => {
      calls.push('generate.more');
      raised.push(input);
      return Promise.resolve({ jobIds: [] });
    };
    await openPopover(root);

    pressKey('Delete', { shiftKey: true, code: 'Delete' });

    await until(() => {
      expect(studio.clear.calls).toBe(1);
    });
    await until(() => {
      expect(document.body.querySelector('.c-toast-host button')).not.toBeNull();
    });
    // the running job goes on; every job that waited is gone
    expect(queue.gallery.jobs.filter((job) => job.state === 'cancelled')).toHaveLength(4);

    click(need(document.body, '.c-toast-host button'));
    await until(() => {
      expect(raised).toHaveLength(2);
    });
    // the cut-out goes back as it was, between the two generations, in the old order; each generation into its own request
    expect(calls).toEqual(['generate.more', 'postprocess.run', 'generate.more']);
    expect(cutouts).toEqual([cutout]);
    expect(raised).toEqual([
      { turnId: fox.turn.id, seeds: [7, 8] },
      { turnId: bird.turn.id, seeds: [9] },
    ]);
  });
});
