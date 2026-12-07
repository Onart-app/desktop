import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { framesWord } from '../shared/lib/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need, stubScrollArea } from './gallery-harness.ts';
import { triggerOf } from './queue-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { QueuedTurn } from '../testing/fake-queue.ts';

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

/**
 * The scene with one more request, «many» (one frame made, four waiting), its progress told to the queue as the studio tells it, the
 * popover open.
 */
async function openQueue() {
  const scene = makeQueueScene();
  const many = scene.queue.addTurn({
    projectId: scene.project,
    prompt: 'many',
    states: ['queued', 'queued', 'queued', 'queued'],
    minute: 9,
  });
  const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelector('[data-testid="queue-trigger"]')).not.toBeNull();
  });
  const tell = async (turn: QueuedTurn, total: number, cancelled = 0, done = 1): Promise<void> => {
    scene.queue.setQueue({
      turns: [{ turnId: turn.turn.id, total, done, failed: 0, cancelled }],
    });
    // the event reaches the row: a few turns of the loop, as a person's next press comes after them
    let turns = 0;
    await until(() => {
      turns += 1;
      expect(turns).toBeGreaterThan(10);
    });
  };
  await tell(many, 5);
  click(triggerOf(one.root));
  await until(() => {
    expect(rowOf(many)).not.toBeNull();
  });
  return { ...scene, ...one, many, tell };
}

const rowOf = (turn: QueuedTurn): HTMLElement | null =>
  document.body.querySelector<HTMLElement>(`[data-queue-row][data-key="${turn.turn.id}"]`);
const fieldOf = (turn: QueuedTurn): HTMLInputElement =>
  need(rowOf(turn) ?? document.body, 'input') as HTMLInputElement;
const button = (turn: QueuedTurn, label: string): HTMLElement =>
  need(rowOf(turn) ?? document.body, `button[aria-label="${label}"]`);
const words = () => w().web.widgets.cTopBar.queue;

/** Types a number into the row's field and settles it with Enter, as a person does. */
function type(turn: QueuedTurn, value: number): void {
  const input = fieldOf(turn);
  input.value = String(value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

describe('the frames stepper of a queued request', () => {
  it('reads made / total, and a press of − takes only the last waiting frame, with one toast to undo', async () => {
    const { queue, many } = await openQueue();

    expect(rowOf(many)?.querySelector('.c-stepper__prefix')?.textContent).toBe('1/');
    expect(fieldOf(many).value).toBe('5');
    click(button(many, words().lessFrames));

    await until(() => {
      expect(queue.calls.cancel).toEqual([{ id: many.jobs[3]?.id }]);
    });
    await until(() => {
      expect(toasts.map((toast) => toast.text)).toEqual([
        w().web.features.queueActions.frameCancelled,
      ]);
    });
    expect(toasts[0]?.undo).toBeDefined();
  });

  it('three presses of − are one toast that sends all three seeds back into the same request', async () => {
    const { queue, many, tell } = await openQueue();

    for (const lowered of [1, 2, 3]) {
      click(button(many, words().lessFrames));
      await until(() => {
        expect(queue.calls.cancel).toHaveLength(lowered);
      });
      // the studio's answer: one frame fewer in the request
      await tell(many, 5, lowered);
      expect(fieldOf(many).value).toBe(String(5 - lowered));
    }

    await until(() => {
      expect(toasts.map((toast) => toast.text)).toEqual([
        w().web.features.queueActions.framesLowered(framesWord(3)),
      ]);
    });
    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(queue.calls.more.flatMap((call) => call.seeds ?? []).sort()).toEqual(
        many.jobs
          .slice(1)
          .map((job) => job.seed)
          .sort(),
      );
    });
    expect(queue.calls.more.every((call) => call.turnId === many.turn.id)).toBe(true);
  });

  it('a press of + sends one generate.more of one frame and no toast', async () => {
    const { queue, many } = await openQueue();

    click(button(many, words().moreFrames));

    await until(() => {
      expect(queue.calls.more).toEqual([{ turnId: many.turn.id, count: 1 }]);
    });
    expect(toasts).toHaveLength(0);
    expect(queue.calls.cancel).toEqual([]);
  });

  it('a higher number typed is one generate.more of the difference, even when Enter and blur both settle it', async () => {
    const { queue, many } = await openQueue();

    type(many, 8);
    fieldOf(many).dispatchEvent(new FocusEvent('blur'));

    await until(() => {
      expect(queue.calls.more).toEqual([{ turnId: many.turn.id, count: 3 }]);
    });
  });

  it('a number typed below the frames that cannot be taken off lands on the least and cancels only the waiting ones', async () => {
    const { queue, many, tell } = await openQueue();
    // two made, four waiting, seven in all: the least total is 3
    await tell(many, 7, 0, 2);
    expect(rowOf(many)?.querySelector('.c-stepper__prefix')?.textContent).toBe('2/');

    type(many, 1);

    await until(() => {
      expect(queue.calls.cancel).toEqual(many.jobs.map((job) => ({ id: job.id })));
    });
    expect(fieldOf(many).value).toBe('3');
  });

  it('a request the studio does not count has no stepper', async () => {
    const { many, fox } = await openQueue();

    expect(rowOf(fox)?.querySelector('input')).toBeNull();
    expect(rowOf(many)?.querySelector('input')).not.toBeNull();
  });
});
