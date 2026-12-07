import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import { formatPercent, LONG_PRESS_MS } from '../../../shared/lib/index.ts';

import CGalleryPending from './index.vue';

import type { PendingEntry } from '../sections.ts';

/** An `Image` that decodes at once, like a browser with the bytes in hand. */
class FakeImage {
  src = '';
  decode(): Promise<void> {
    return Promise.resolve();
  }
}

/** Answers per URL: a picture, or `null` for a 404; a function answers later (a slow picture). */
let answers: Record<string, Response | null | (() => Promise<Response>)> = {};
let serial = 0;
let revoke = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  answers = {};
  serial = 0;
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const answer = answers[url];
      if (typeof answer === 'function') {
        return answer();
      }
      return Promise.resolve(answer ?? new Response('{}', { status: 404 }));
    }),
  );
  URL.createObjectURL = vi.fn(() => `blob:preview-${String((serial += 1))}`);
  revoke = vi.fn();
  URL.revokeObjectURL = revoke;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

// a wrapper left mounted would patch the cleared body later (an unhandled «insertBefore of null» under load)
enableAutoUnmount(afterEach);

/** Lets the pending loads run: a preview waits a moment before it is asked for, then its fetch and decode settle. */
const loaded = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(500);
};

const picture = (): Response => new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 });

const entryOf = (overrides: Partial<PendingEntry> = {}): PendingEntry => ({
  kind: 'pending',
  key: 'all:job_0000000001',
  id: 'job_0000000001',
  turnId: 'trn_0000000001',
  more: 0,
  nth: 1,
  total: 1,
  model: 'qwen',
  seed: 7,
  prompt: '',
  settled: null,
  state: 'running',
  progress: 12 / 25,
  loading: false,
  count: { step: 12, steps: 25 },
  skip: false,
  previewUrl: null,
  aspect: 1,
  ...overrides,
});

const tile = (entry: PendingEntry, extra: Record<string, unknown> = {}) =>
  mount(CGalleryPending, {
    props: { entry, paused: false, touch: false, ...extra },
    attachTo: document.body,
  });

const URL_1 = '/jobs/job_0000000001/preview?rev=1';
const URL_2 = '/jobs/job_0000000001/preview?rev=2';

describe('the pending tile', () => {
  it('keeps the picture on screen until the next one has decoded, then swaps and lets the old one go', async () => {
    answers[URL_1] = picture();
    let release: (response: Response) => void = () => undefined;
    answers[URL_2] = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    const wrapper = tile(entryOf({ previewUrl: URL_1 }));
    await loaded();

    await wrapper.setProps({
      entry: entryOf({ previewUrl: URL_2, count: { step: 13, steps: 25 }, progress: 13 / 25 }),
    });
    await loaded();
    expect(wrapper.find('img').attributes('src')).toBe('blob:preview-1'); // the next one is still on its way
    expect(wrapper.find('[data-testid="work-figure"]').text()).toBe(formatPercent(52));

    release(picture());
    await loaded();
    expect(wrapper.find('img').attributes('src')).toBe('blob:preview-2');
    expect(revoke).toHaveBeenCalledWith('blob:preview-1');
  });

  it('does not fetch again while only the count moves, and ignores a picture that lost the race', async () => {
    answers[URL_1] = picture();
    const wrapper = tile(entryOf({ previewUrl: URL_1 }));
    await loaded();
    await wrapper.setProps({
      entry: entryOf({ previewUrl: URL_1, count: { step: 13, steps: 25 } }),
    });
    await loaded();
    expect(fetch).toHaveBeenCalledTimes(1);

    let slow: (response: Response) => void = () => undefined;
    answers[URL_2] = () =>
      new Promise<Response>((resolve) => {
        slow = resolve;
      });
    await wrapper.setProps({ entry: entryOf({ previewUrl: URL_2 }) });
    await wrapper.setProps({ entry: entryOf({ previewUrl: null }) }); // the job moved on: none now
    slow(picture());
    await loaded();
    expect(wrapper.find('img').exists()).toBe(false);
  });

  it('never cancels a load that is under way: a slow link still lands pictures, and the newest is fetched next', async () => {
    const URL_3 = '/jobs/job_0000000001/preview?rev=3';
    let release1: (response: Response) => void = () => undefined;
    answers[URL_1] = () =>
      new Promise<Response>((resolve) => {
        release1 = resolve;
      });
    answers[URL_2] = picture(); // superseded before it is asked for
    answers[URL_3] = picture();
    const wrapper = tile(entryOf({ previewUrl: URL_1 }));
    await loaded();
    await wrapper.setProps({ entry: entryOf({ previewUrl: URL_2 }) });
    await wrapper.setProps({ entry: entryOf({ previewUrl: URL_3 }) });
    await loaded();
    expect(wrapper.find('img').exists()).toBe(false); // the first load is still running, not aborted

    release1(picture());
    await loaded();

    expect(wrapper.find('img').exists()).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2); // rev 1, then straight to rev 3
    expect(vi.mocked(fetch).mock.calls[1]?.[0]).toBe(URL_3);
    expect(wrapper.find('img').attributes('src')).toBe('blob:preview-2');
  });

  it('keeps the picture on screen when a later fetch fails', async () => {
    answers[URL_1] = picture();
    const wrapper = tile(entryOf({ previewUrl: URL_1 }));
    await loaded();
    expect(wrapper.find('img').attributes('src')).toBe('blob:preview-1');

    await wrapper.setProps({ entry: entryOf({ previewUrl: URL_2 }) }); // a 404: the entry is gone
    await loaded();

    expect(wrapper.find('img').attributes('src')).toBe('blob:preview-1');
    expect(wrapper.find('.c-gallery-work__bar').exists()).toBe(false);
    expect(revoke).not.toHaveBeenCalled();
  });

  it('goes back to the plain surface when the picture cannot be had', async () => {
    const wrapper = tile(entryOf({ previewUrl: URL_1 })); // no answer: a 404
    await loaded();

    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.find('[data-testid="work-focus"]').exists()).toBe(false);
    expect(wrapper.find('.c-gallery-work__bar').exists()).toBe(true);
    // the bar is named by the state word alone: the tile's full label (the word, the step, the queue) is the group's, read once
    expect(wrapper.find('.c-gallery-work__bar').attributes('aria-label')).toBe(
      w().web.entities.frame.job.state.generating,
    );

    answers[URL_2] = picture(); // the next revision works
    await wrapper.setProps({ entry: entryOf({ previewUrl: URL_2 }) });
    await loaded();
    expect(wrapper.find('img').exists()).toBe(true);
  });

  it('drops the picture, and releases it, when the job has none any more or the tile goes', async () => {
    answers[URL_1] = picture();
    const wrapper = tile(entryOf({ previewUrl: URL_1 }));
    await loaded();

    await wrapper.setProps({ entry: entryOf({ previewUrl: null }) });
    expect(wrapper.find('img').exists()).toBe(false);
    expect(revoke).toHaveBeenCalledWith('blob:preview-1');
  });
});

describe('the pending tile’s words and buttons', () => {
  it('gives a touch screen the «⋯» alone, its menu cancels', () => {
    const wrapper = tile(entryOf(), { touch: true });
    expect(wrapper.find('[data-testid="work-cancel"]').exists()).toBe(false);
  });
});

describe('the pending tile’s menu', () => {
  it('says a right click is not a finger', async () => {
    const wrapper = tile(entryOf());
    await wrapper.trigger('contextmenu', { clientX: 5, clientY: 6 });

    expect(wrapper.emitted('menu')).toEqual([
      [expect.objectContaining({ id: 'job_0000000001' }), { x: 5, y: 6 }, false],
    ]);
  });

  it('on touch asks for the menu by the «⋯» only: a long press and its contextmenu just keep the system menu away', async () => {
    vi.useFakeTimers();
    const wrapper = tile(entryOf(), { touch: true });
    (wrapper.element as HTMLElement).dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerType: 'touch',
        clientX: 7,
        clientY: 8,
      }),
    );
    vi.advanceTimersByTime(LONG_PRESS_MS + 1);
    const system = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 7,
      clientY: 8,
    });
    Object.defineProperty(system, 'pointerType', { value: 'touch' });
    (wrapper.element as HTMLElement).dispatchEvent(system);
    expect(system.defaultPrevented).toBe(true);
    expect(wrapper.emitted('menu')).toBeUndefined();

    await wrapper.find('.c-gallery-pending__more button').trigger('click');
    expect(wrapper.emitted('menu')).toEqual([
      [expect.objectContaining({ id: 'job_0000000001' }), { x: 0, y: 0 }, true],
    ]);
  });
});
