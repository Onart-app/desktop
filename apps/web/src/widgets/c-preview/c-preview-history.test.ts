import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { TOUCH_QUERY } from '../../shared/lib/index.ts';
import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { fakeId } from '../../testing/fake-ids.ts';
import { fakeJob } from '../../testing/fake-gallery.ts';
import { A, B, C, fakePreviewStudio } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { mounted, press, pressOn, toastTexts } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { Frame, FrameId, Job, JobId } from '@onart/contracts';

/** The frame the fake studio holds under `id`. */
const need = (frames: Map<FrameId, Frame>, id: FrameId): Frame => {
  const found = frames.get(id);
  if (found === undefined) {
    throw new Error(`no frame ${id}`);
  }
  return found;
};

/**
 * A card of A (the main) and B (an edit of it), and C a card of its own: the preview over a studio that answers `frames.versions`,
 * `frames.setMain` and `frames.trash` for them.
 */
async function openCard(
  frameId: FrameId,
  marks: Pick<Frame, 'vote' | 'comment'> = {},
  jobs: readonly Job[] = [],
) {
  const studio = fakePreviewStudio();
  const { frames, calls } = studio;
  frames.set(A, { ...need(frames, A), ...marks });
  frames.set(B, { ...need(frames, B), cardId: A, main: false });
  const setMain = vi.fn((input: { id: FrameId }) => {
    for (const id of [A, B]) {
      const row = { ...need(frames, id) };
      if (id === input.id) {
        delete row.main;
      } else {
        row.main = false;
      }
      frames.set(id, row);
    }
    return Promise.resolve(structuredClone(frames.get(input.id)));
  });
  const cancel = vi.fn((input: { id: JobId }) => Promise.resolve({ cancelled: [input.id] }));
  const client = {
    ...studio.client,
    frames: {
      ...studio.client.frames,
      versions: () =>
        Promise.resolve(structuredClone({ cardId: A, items: [frames.get(A), frames.get(B)] })),
      setMain,
    },
    jobs: {
      ...studio.client.jobs,
      list: () => Promise.resolve(structuredClone(jobs)),
      cancel: cancel,
    },
  } as unknown as typeof studio.client;
  const view = mountPreview(client, frameId, [A, C]);
  mounted.push(view.wrapper);
  await until(() => {
    expect(view.wrapper.findAll(CIRCLE)).toHaveLength(jobs.length === 0 ? 2 : 3);
  });
  return { ...view, calls, setMain, frames, cancel };
}

/** The circles of the history bar, and the button of each that a press lands on. */
const CIRCLE = '[data-testid="preview-history"] [data-testid="ref-circle"]';
const BODY = `${CIRCLE} button.c-ref-circles__circle`;
const BADGE = `${CIRCLE} [data-testid="ref-circle-remove"]`;

let toastHost: ReturnType<typeof mount<typeof CToastHost>>;
beforeEach(() => {
  toastHost = mount(CToastHost, { attachTo: document.body });
});
afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  toastHost.unmount();
  clearToasts();
  vi.restoreAllMocks();
});

describe('the card’s history in the viewer', () => {
  it('makes a pressed version the main one and follows it, steps along the history with Shift+← / →, and deletes a version alone with an undo', async () => {
    const { wrapper, setMain, calls } = await openCard(A);
    const picks = wrapper.findAll(BODY);
    await picks[1]?.trigger('click');
    await until(() => {
      expect(setMain).toHaveBeenCalledWith({ id: B });
      expect(wrapper.emitted('open')).toEqual([[B]]);
    });
    await wrapper.setProps({ frameId: B });

    // Shift+← steps the main back along the history; the viewer follows it
    press('ArrowLeft', { shiftKey: true });
    await until(() => {
      expect(setMain).toHaveBeenLastCalledWith({ id: A });
      expect(wrapper.emitted('open')?.at(-1)).toEqual([A]);
    });
    await wrapper.setProps({ frameId: A });

    // the badge on a version: that version alone goes to the trash, the toast offers the undo, and no stub is left in the bar
    await wrapper.findAll(BADGE)[1]?.trigger('click');
    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [B], versionOnly: true });
      expect(toastTexts().join()).toContain(w().web.entities.frame.version.removed);
    });
    await until(() => {
      expect(wrapper.find('[data-testid="preview-history"]').exists()).toBe(false);
    });
  });

  it('stays on a pressed version while the write is under way: no read of the old main flips the viewer back', async () => {
    const { wrapper, setMain } = await openCard(A);
    // the write never lands here, so every read of the history still says A is the main
    setMain.mockImplementation(() => new Promise<never>(() => undefined));

    await wrapper.findAll(BODY)[1]?.trigger('click');
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[B]]);
    });
    // the route follows, as the page does
    await wrapper.setProps({ frameId: B });
    await flushPromises();
    await flushPromises();

    expect(wrapper.emitted('open')).toEqual([[B]]);
  });

  it('shows on an open version the vote and the comment its card’s main holds', async () => {
    const { wrapper } = await openCard(B, { vote: 'like', comment: 'on the card' });
    await until(() => {
      expect(wrapper.find('[data-testid="preview-comment"] textarea').element).toHaveProperty(
        'value',
        'on the card',
      );
      expect(wrapper.find('[data-testid="preview-votes"] [aria-pressed="true"]').exists()).toBe(
        true,
      );
    });
  });
});

describe('Shift on a version’s badge or menu row', () => {
  const confirmDialog = (): Element | null => document.body.querySelector('[role="alertdialog"]');
  const confirmYes = (): void => {
    document.body.querySelector<HTMLElement>('[data-testid="confirm-action"]')?.click();
  };

  afterEach(() => {
    for (const leftover of document.body.querySelectorAll('[role="alertdialog"], .c-menu')) {
      leftover.remove();
    }
  });

  it('asks once, then deletes that version alone for good through frames.purge, and the viewer steps off it to the main', async () => {
    const { wrapper, calls } = await openCard(B);

    await wrapper.findAll(BADGE)[1]?.trigger('click', { shiftKey: true });

    await until(() => {
      expect(confirmDialog()).not.toBeNull();
    });
    // nothing has moved before the answer, and the viewer still shows the version
    expect(calls.trash).not.toHaveBeenCalled();
    expect(calls.purge).not.toHaveBeenCalled();
    expect(wrapper.emitted('open')).toBeUndefined();
    confirmYes();
    await until(() => {
      expect(calls.purge).toHaveBeenCalledWith({ ids: [B], versionOnly: true, active: true });
    });
    expect(calls.trash).not.toHaveBeenCalled();
    expect(wrapper.emitted('open')).toEqual([[A]]);
  });
});

describe('the work cell', () => {
  /** Two requests of the card waiting in the queue: the cell stands for both. */
  const queued = (): Job[] =>
    [1, 2].map((n) =>
      fakeJob({
        cardId: A,
        turnId: fakeId('trn', 40 + n),
        state: 'queued',
        createdAt: `2026-10-17T10:00:0${String(n)}.000Z`,
      }),
    );
  const WORK = `${CIRCLE}:last-child button.c-ref-circles__circle`;

  it('says how many jobs it stands for before the engine counts steps: «N / M: state» in its name', async () => {
    const { wrapper } = await openCard(A, {}, queued());
    expect(wrapper.find(WORK).attributes('aria-label')).toBe(
      `1 / 2: ${w().web.entities.frame.version.working}: ${w().web.entities.frame.version.compareWorking}`,
    );
  });

  it('answers Delete on its focus alone: the job is cancelled once and the viewer neither trashes the card nor leaves it', async () => {
    const { wrapper, calls, cancel } = await openCard(A, {}, queued());
    const cell = wrapper.find<HTMLElement>(WORK).element;
    cell.focus();

    const event = pressOn(cell, 'Delete');
    await until(() => {
      expect(cancel).toHaveBeenCalledTimes(1);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(calls.trash).not.toHaveBeenCalled();
    expect(wrapper.emitted('open')).toBeUndefined();
    expect(wrapper.emitted('close')).toBeUndefined();
  });
});

describe('comparing versions from the history', () => {
  const held = (key: 'ctrlKey' | 'metaKey') => ({ [key]: true });

  it('Ctrl (or Cmd) on another version compares it with the one on screen and a plain press still makes it main; Esc returns to the version that was shown', async () => {
    const { wrapper, setMain } = await openCard(A);
    const picks = wrapper.findAll(BODY);
    await picks[1]?.trigger('click', held('ctrlKey'));
    expect(wrapper.emitted('open')).toEqual([[A, B]]);
    expect(setMain).not.toHaveBeenCalled();
    await picks[1]?.trigger('click', held('metaKey'));
    expect(wrapper.emitted('open')?.at(-1)).toEqual([A, B]);
    // Ctrl on the version on screen compares nothing
    await picks[0]?.trigger('click', held('ctrlKey'));
    expect(wrapper.emitted('open')).toHaveLength(2);

    await wrapper.setProps({ frameId: A, againstId: B });
    await until(() => {
      expect(wrapper.find('[data-testid="preview-compare-row-model"]').exists()).toBe(true);
    });
    press('Escape');
    expect(wrapper.emitted('open')?.at(-1)).toEqual([A]);
    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('names the Ctrl+click in the tooltip of a version that is not on screen, and says why the version in work has none', async () => {
    const { wrapper } = await openCard(A, {}, [
      fakeJob({
        cardId: A,
        state: 'queued',
        createdAt: '2026-10-17T10:00:01.000Z',
      }),
    ]);
    const names = wrapper.findAll(BODY).map((circle) => circle.attributes('aria-label'));
    expect(names[2]).toContain(w().web.entities.frame.version.working);
    // a Ctrl+click on the work cell opens nothing
    await wrapper.findAll(BODY)[2]?.trigger('click', held('ctrlKey'));
    expect(wrapper.emitted('open')).toBeUndefined();
  });

  it('offers «Порівняти» in the long-press menu of a version on a finger, and it opens the same comparison', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === TOUCH_QUERY,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    try {
      const { wrapper } = await openCard(A);
      await wrapper.findAll(CIRCLE)[1]?.trigger('contextmenu', { clientX: 20, clientY: 20 });
      await until(() => {
        expect(document.body.textContent).toContain(w().web.features.frameActions.rows.compare);
      });
      const row = [...document.querySelectorAll<HTMLElement>('[role="menuitem"], button')].find(
        (item) => item.textContent.trim() === 'Порівняти',
      );
      row?.click();
      await until(() => {
        expect(wrapper.emitted('open')).toEqual([[A, B]]);
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
