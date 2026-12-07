import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame } from '../testing/fake-gallery.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { click, mountGallery, need, press, stubScrollArea, tileOf } from './gallery-harness.ts';
import { popoverOf, pressKey, rowsOf, triggerOf } from './queue-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import { until } from '../testing/until.ts';

/** Sets the viewport width the layout's `matchMedia` queries are judged by. */
const setWidth = (width: number): void => {
  vi.stubGlobal('matchMedia', (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    return {
      matches: max?.[1] !== undefined && width <= Number(max[1]),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  });
};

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

/** The scene mounted on its open project, the popover open. */
async function openQueue(scene = makeQueueScene()) {
  const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelector('[data-testid="queue-trigger"]')).not.toBeNull();
  });
  click(triggerOf(one.root));
  await until(() => {
    expect(rowsOf().length).toBeGreaterThan(0);
  });
  return { ...scene, ...one };
}

const rowCancel = (index: number): HTMLElement => {
  const row = document.body.querySelectorAll('[data-queue-row]')[index];
  return need(row ?? document.body, '.c-queue-row__cancel');
};
const undo = (): HTMLElement => need(document.body, '.c-toast__undo');

describe('cancelling from the popover', () => {
  it('takes off the request in work by its turn with the × of «Зараз», and the toast puts all its seeds back into it', async () => {
    const { queue, fox } = await openQueue();

    click(rowCancel(0));

    // the running frame and the two that wait, in one call
    await until(() => {
      expect(queue.calls.cancel).toEqual([{ turnId: fox.turn.id }]);
    });
    await until(() => {
      undo();
    });
    click(undo());
    await until(() => {
      expect(queue.calls.more).toHaveLength(1);
    });
    expect(queue.calls.threadsGet).toEqual([fox.jobs[0]?.threadId]);
    expect(queue.calls.more[0]).toEqual({
      turnId: fox.turn.id,
      seeds: fox.jobs.map((job) => job.seed),
    });
    expect(queue.gallery.calls.submit).toEqual([]);
  });

  it('takes off a waiting request by its turn with the × of «Далі»', async () => {
    const { queue, bird } = await openQueue();

    click(rowCancel(1));

    await until(() => {
      expect(queue.calls.cancel).toEqual([{ turnId: bird.turn.id }]);
    });
  });

  it('sends a cancelled post-processing turn again through postprocess.run', async () => {
    const scene = makeQueueScene();
    const upscale = scene.queue.addTurn({
      projectId: scene.project,
      postprocess: 'upscale-2048',
      minute: 6,
    });
    const { queue } = await openQueue(scene);
    const index = rowsOf().findIndex((row) => row[2] === 'Збільшити до 2048');

    click(rowCancel(index));
    await until(() => {
      expect(undo()).toBeDefined();
    });
    click(undo());

    await until(() => {
      expect(queue.gallery.calls.postprocess).toHaveLength(1);
    });
    expect(queue.gallery.calls.postprocess[0]).toMatchObject({ kind: 'upscale-2048' });
    expect(queue.gallery.calls.submit).toEqual([]);
    expect(upscale.jobs).toHaveLength(1);
  });

  it('an undo that cannot find its request puts nothing back', async () => {
    const { queue } = await openQueue();
    queue.turns.length = 0;

    click(rowCancel(0));
    await until(() => {
      expect(undo()).toBeDefined();
    });
    click(undo());

    await until(() => {
      expect(queue.calls.cancel).toHaveLength(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(queue.calls.more).toEqual([]);
  });
});

describe('cancelling from the gallery', () => {
  /** The pending tile whose job runs: the host of the work layer that breathes. */
  function runningTile(root: ParentNode): HTMLElement {
    const host = need(root, '.c-gallery-work_running').parentElement;
    if (host === null) {
      throw new Error('the work layer has no tile');
    }
    return host;
  }

  async function openGallery() {
    const scene = makeQueueScene();
    const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
    mounted.push(one);
    await until(() => {
      expect(one.root.querySelectorAll('.c-gallery-pending')).toHaveLength(2);
    });
    return { ...scene, ...one };
  }

  it('stops a job with the × of its pending tile', async () => {
    const { root, queue, fox } = await openGallery();
    const tile = runningTile(root);

    click(need(tile, '[data-testid="work-cancel"] button'));

    await until(() => {
      expect(queue.calls.cancel).toEqual([{ id: fox.jobs[0]?.id }]);
    });
  });

  it('«Зняти запит» in the context menu cancels the whole turn', async () => {
    const { root, queue, fox } = await openGallery();
    const tile = runningTile(root);

    tile.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await until(() => {
      expect(document.body.querySelectorAll('.c-menu__item')).toHaveLength(2);
    });

    click(need(document.body, '.c-menu__item:nth-of-type(2)'));
    await until(() => {
      expect(queue.calls.cancel).toEqual([{ turnId: fox.turn.id }]);
    });
  });

  it('cancels the tile under the pointer with Del, and its turn with Shift+Del', async () => {
    const { root, queue, fox } = await openGallery();
    const tile = runningTile(root);

    tile.dispatchEvent(new MouseEvent('mouseenter'));
    press('Delete');
    await until(() => {
      expect(queue.calls.cancel).toEqual([{ id: fox.jobs[0]?.id }]);
    });

    press('Delete', { shiftKey: true });
    await until(() => {
      expect(queue.calls.cancel).toHaveLength(2);
    });
    expect(queue.calls.cancel[1]).toEqual({ turnId: fox.turn.id });
  });

  it('leaves Del to the selection when frames are selected, even over a pending tile', async () => {
    const scene = makeQueueScene();
    const frame = fakeFrame({ projectId: scene.project });
    scene.queue.gallery.frames = [frame];
    const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
    mounted.push(one);
    await until(() => {
      expect(one.root.querySelectorAll('.c-gallery-pending')).toHaveLength(2);
    });
    click(tileOf(one.root, frame));
    need(one.root, '.c-gallery-pending').dispatchEvent(new MouseEvent('mouseenter'));

    press('Delete');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(scene.queue.calls.cancel).toEqual([]);
  });
});

describe('on the phone', () => {
  it('the pause button of the sheet sends the pause request', async () => {
    setWidth(500);
    const scene = makeQueueScene();
    const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
    mounted.push(one);
    await until(() => {
      expect(one.root.querySelector('[data-testid="queue-trigger"]')).not.toBeNull();
    });

    click(triggerOf(one.root));
    await until(() => {
      expect(document.body.querySelector('.c-popover_sheet')).not.toBeNull();
    });
    click(need(popoverOf() ?? document.body, 'button[aria-label="Пауза черги"]'));
    await until(() => {
      expect(scene.queue.calls.pause).toBe(1);
    });
  });
});

describe('after the popover closes', () => {
  it('leaves Del alone', async () => {
    const { queue } = await openQueue();
    pressKey('Escape');
    await until(() => {
      expect(popoverOf()).toBeNull();
    });
    press('Delete');
    expect(queue.calls.cancel).toEqual([]);
  });
});
