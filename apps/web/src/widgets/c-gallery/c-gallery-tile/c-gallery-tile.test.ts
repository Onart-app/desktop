import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { LONG_PRESS_MS } from '../../../shared/lib/index.ts';
import { entryOf, tile } from './tile-fixture.ts';

import type { FrameEntry } from '../sections.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  document.body.replaceChildren();
});

describe('the tile’s menu', () => {
  it('says a right click is not a finger', async () => {
    const wrapper = tile(entryOf());
    await wrapper.trigger('contextmenu', { clientX: 5, clientY: 6 });

    expect(wrapper.emitted('menu')).toEqual([
      [expect.objectContaining({ id: 'frm_0000000001' }), { x: 5, y: 6 }, false],
    ]);
  });

  it('asks for the menu from the «⋯» of a touch screen, as a finger’s', async () => {
    const wrapper = tile(entryOf(), { touch: true });
    await wrapper.get('[data-testid="tile-more"]').trigger('click');

    expect(wrapper.emitted('menu')).toEqual([
      [expect.objectContaining({ id: 'frm_0000000001' }), expect.any(Object), true],
    ]);
    expect(wrapper.emitted('pick')).toBeUndefined();
    expect(wrapper.emitted('tap')).toBeUndefined();
  });
});

describe('a finger on the tile', () => {
  const down = (el: Element, pointerType: string): void => {
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType }));
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds once on a long press, ignores the click that ends it and never asks for a menu', async () => {
    const wrapper = tile(entryOf());
    down(wrapper.element as HTMLElement, 'touch');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    const menu = new PointerEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
    });
    (wrapper.element as HTMLElement).dispatchEvent(menu);
    await wrapper.trigger('click');

    expect(wrapper.emitted('hold')).toHaveLength(1);
    expect(wrapper.emitted('tap')).toBeUndefined();
    expect(wrapper.emitted('menu')).toBeUndefined();
    expect(menu.defaultPrevented).toBe(true);
  });

  it('does not hold from a press on the like or the «⋯», which have their own click', () => {
    const wrapper = tile(entryOf(), { touch: true });
    down(wrapper.get('[data-testid="tile-toggle-like"]').element, 'touch');
    down(wrapper.get('[data-testid="tile-more"]').element, 'touch');
    vi.advanceTimersByTime(LONG_PRESS_MS);

    expect(wrapper.emitted('hold')).toBeUndefined();
    expect(wrapper.emitted('carry')).toBeUndefined();
  });
});

describe('the tile’s hover for the keys', () => {
  it('lets go of the store’s hovered frame when it is removed with keyboard focus', () => {
    const hover = vi.fn();
    const wrapper = tile(entryOf(), { tabStop: true, onHover: hover });
    const el = wrapper.element as HTMLElement;
    vi.spyOn(el, 'matches').mockReturnValue(true);
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(hover).toHaveBeenLastCalledWith(entryOf(), true);
    wrapper.unmount();

    expect(hover).toHaveBeenCalledTimes(2);
    expect(hover).toHaveBeenLastCalledWith(entryOf(), false);
  });
});

describe('the tile’s carry', () => {
  it('is not a browser-draggable element and offers every press to the carry', () => {
    const wrapper = tile(entryOf());
    expect(wrapper.attributes('draggable')).toBe('false');
    const press = new PointerEvent('pointerdown', {
      bubbles: true,
      pointerType: 'mouse',
      button: 0,
    });
    (wrapper.element as HTMLElement).dispatchEvent(press);
    expect(wrapper.emitted('carry')).toEqual([[entryOf(), press]]);
  });
});

describe('the tile’s comment button', () => {
  const button = (wrapper: ReturnType<typeof tile>) =>
    wrapper.get('[data-testid="tile-bar"] [data-testid="tile-comment"]');

  it('asks for the comment on a press without selecting, opening or reaching the tile behind', async () => {
    const wrapper = tile(entryOf());
    await button(wrapper).trigger('click');
    expect(wrapper.emitted('comment')).toHaveLength(1);
    expect(wrapper.emitted('pick')).toBeUndefined();
    expect(wrapper.emitted('tap')).toBeUndefined();
    expect(wrapper.emitted('open')).toBeUndefined();
  });
});

const workOf = () => ({
  kind: 'pending' as const,
  key: 'work:frm_0000000001',
  id: 'job_0000000001' as const,
  turnId: 'trn_0000000002' as const,
  more: 0,
  nth: 1,
  total: 1,
  model: 'stub',
  seed: 1,
  prompt: '',
  settled: null,
  state: 'running' as const,
  progress: 0.4,
  loading: false,
  count: { step: 4, steps: 10 },
  skip: false,
  previewUrl: null,
  aspect: 0.5,
});

describe('a card with work', () => {
  it('draws the work on the tile over the picture, and its × cancels the job without touching the tile', async () => {
    const work = workOf();
    const wrapper = tile(entryOf({ work }));

    await wrapper.get('[data-testid="work-cancel"] button').trigger('click');

    expect(wrapper.emitted('cancel')).toEqual([[work]]);
    expect(wrapper.emitted('pick')).toBeUndefined();
  });

  it('draws the × on a finger’s tile too, and no bar with it', () => {
    const wrapper = tile(entryOf({ work: workOf() }), { touch: true });
    expect(wrapper.find('[data-testid="work-cancel"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="tile-bar"]').exists()).toBe(false);
  });
});

describe('the tile’s bar', () => {
  /** What the bar holds, left to right: each button's test id, and «+» after a toggle that is set. */
  const barOf = (wrapper: ReturnType<typeof tile>): string[] =>
    wrapper
      .get('[data-testid="tile-bar"]')
      .findAll('button')
      .filter((button) => button.attributes('data-testid') !== 'tile-more')
      .map((button) => {
        const set = button.attributes('aria-pressed') === 'true' ? '+' : '';
        return `${(button.attributes('data-testid') ?? '').replace('tile-toggle-', '')}${set}`;
      });
  const combos: [string, Partial<FrameEntry>, string[]][] = [
    [
      'a like and a star',
      { vote: 'like', favorite: true },
      ['like+', 'dislike', 'favorite+', 'tile-comment'],
    ],
    ['neither', {}, ['like', 'dislike', 'favorite', 'tile-comment']],
  ];

  it.each(combos)('shows %s at rest on the toggles', (_name, overrides, set) => {
    const wrapper = tile(entryOf(overrides));
    expect(barOf(wrapper)).toEqual(set);
  });

  it('asks for the votes and the star, and a click on the bar or its padding reaches nothing behind it', async () => {
    const wrapper = tile(entryOf());
    for (const name of ['like', 'dislike', 'favorite']) {
      await wrapper.get(`[data-testid="tile-toggle-${name}"]`).trigger('click');
    }
    await wrapper.get('[data-testid="tile-bar"]').trigger('click');
    await wrapper.get('[data-testid="tile-bar"]').trigger('dblclick');

    expect(wrapper.emitted('like')).toHaveLength(1);
    expect(wrapper.emitted('dislike')).toHaveLength(1);
    expect(wrapper.emitted('favorite')).toHaveLength(1);
    expect(wrapper.emitted('pick')).toBeUndefined();
    expect(wrapper.emitted('open')).toBeUndefined();
  });

  it('does not toggle on a pointer click that lands outside its button’s drawn box', async () => {
    const wrapper = tile(entryOf());
    // no layout in happy-dom: every box is empty, so a click with a position is outside it; a keyboard's (detail 0) has none
    await wrapper
      .get('[data-testid="tile-toggle-like"]')
      .trigger('click', { detail: 1, clientX: 5, clientY: 5 });
    expect(wrapper.emitted('like')).toBeUndefined();
    expect(wrapper.emitted('pick')).toBeUndefined();
    await wrapper.get('[data-testid="tile-toggle-like"]').trigger('click', { detail: 0 });
    expect(wrapper.emitted('like')).toHaveLength(1);
  });

  it('holds «Відновити» and, on the PC, «Видалити назавжди» in the trash view, with no votes', () => {
    const entry = entryOf({ vote: 'like' });
    expect(barOf(tile(entry, { trash: true, canPurge: true }))).toEqual([
      'tile-restore',
      'tile-purge',
    ]);
    expect(barOf(tile(entry, { trash: true }))).toEqual(['tile-restore']);
    expect(barOf(tile(entry, { trash: true, touch: true }))).toEqual(['tile-restore']);
  });

  it('holds only what the anonymous session may do: the comment, no votes, no star', () => {
    expect(barOf(tile(entryOf({ vote: 'like' }), {}, true))).toEqual(['tile-comment']);
    expect(barOf(tile(entryOf(), { touch: true }, true))).toEqual(['tile-comment']);
  });
});

describe('the tile’s corner chip, «Застосувати параметри»', () => {
  const corner = (wrapper: ReturnType<typeof tile>) => wrapper.find('[data-testid="tile-corner"]');
  const over = async (extra: Record<string, unknown> = {}, overrides: Partial<FrameEntry> = {}) => {
    const wrapper = tile(entryOf(overrides), extra);
    await wrapper.trigger('mouseenter');
    return wrapper;
  };

  it('is drawn for the keyboard’s visible focus as for the pointer', async () => {
    const wrapper = tile(entryOf(), { tabStop: true });
    const el = wrapper.element as HTMLElement;
    vi.spyOn(el, 'matches').mockReturnValue(true);
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await nextTick();
    expect(corner(wrapper).exists()).toBe(true);
  });

  it('is not opened by a selection, and not on a carried tile', async () => {
    expect(corner(tile(entryOf(), { selected: true })).exists()).toBe(false);
    expect(corner(await over({ carried: true })).exists()).toBe(false);
  });

  it('is not drawn for a frame with no request, in work, in the trash, with several frames selected, or on a touch screen', async () => {
    expect(corner(await over({}, { work: workOf() })).exists()).toBe(false);
    expect(corner(await over({}, { hasParams: false })).exists()).toBe(false);
    expect(corner(await over({ trash: true })).exists()).toBe(false);
    expect(corner(await over({ crowd: true })).exists()).toBe(false);
    expect(corner(await over({ touch: true })).exists()).toBe(false);
  });

  it('asks for the parameters on a press without selecting, opening or reaching the tile behind', async () => {
    const wrapper = await over();
    await wrapper.get('[data-testid="tile-params"]').trigger('click');
    await corner(wrapper).trigger('click');
    await corner(wrapper).trigger('dblclick');
    expect(wrapper.emitted('params')).toHaveLength(1);
    expect(wrapper.emitted('pick')).toBeUndefined();
    expect(wrapper.emitted('open')).toBeUndefined();
  });
});

describe('the tile’s picture', () => {
  const asked = (wrapper: ReturnType<typeof tile>): string | undefined =>
    wrapper.get('img').attributes('src');

  it('asks again for a sharper preview when the slider or the window grows it, and for a lighter one when it shrinks', async () => {
    const wrapper = tile(entryOf(), { width: 200, height: 150 });
    expect(asked(wrapper)).toContain('w=256');
    await wrapper.setProps({ width: 400, height: 300 });
    expect(asked(wrapper)).toContain('w=768');
    await wrapper.setProps({ width: 1200, height: 720 });
    expect(asked(wrapper)).toContain('w=1600');
    await wrapper.setProps({ width: 200, height: 150 });
    expect(asked(wrapper)).toContain('w=256');
  });

  it('asks again when the screen turns sharper under the same tile', async () => {
    const wrapper = tile(entryOf(), { width: 500, height: 400, ratio: 1 });
    expect(asked(wrapper)).toContain('w=768');
    await wrapper.setProps({ ratio: 2 });
    expect(asked(wrapper)).toContain('w=1600');
  });
});
