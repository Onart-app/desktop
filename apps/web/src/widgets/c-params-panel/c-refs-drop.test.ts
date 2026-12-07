import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { clearToasts } from '../../shared/ui/index.ts';
import { carryIds } from '../../testing/carry.ts';
import { fakeParamsStudio, holdFrames } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import {
  A,
  B,
  C,
  cellOf,
  cleanUp,
  D,
  dragEvent,
  mountReady,
  pickRow,
  refLabels,
  toastTexts,
  undoLastToast,
} from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';
import type { TestCarry } from '../../testing/carry.ts';

// One picture dragged over the references shows «База» and «Референс»; the toggle shows its mode by its icon.

afterEach(() => {
  vi.restoreAllMocks();
  cleanUp();
});
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:preview');
});

const picture = (name: string): File => new File(['x'], name, { type: 'image/png' });
const side = (wrapper: VueWrapper, key: 'base' | 'ref') =>
  wrapper.find<HTMLElement>(`[data-testid="drop-side-${key}"]`);
const targetTexts = (wrapper: VueWrapper): string[] =>
  wrapper.findAll('.c-refs-zone .c-drop-zone__target').map((one) => one.text());
const toggle = (wrapper: VueWrapper) => wrapper.get('[data-testid="edit-toggle"]');
/** The captions of the reference circles the panel draws. */
const image = (n: number): string => w().web.features.compose.chip.image(n);
const base = (): string => w().web.features.compose.chip.base;

/** A browser drag of `files` entering the window: the zone draws its target. */
async function dragFiles(wrapper: VueWrapper, files: File[]): Promise<void> {
  window.dispatchEvent(dragEvent('dragenter', { files }));
  await nextTick();
  expect(wrapper.find('.c-refs-zone .c-drop-zone__target').exists()).toBe(true);
}

/** The drag ends without a drop. */
async function endDrag(): Promise<void> {
  window.dispatchEvent(new Event('dragend'));
  await nextTick();
}

/** A drop of `files` on the area `key`. */
function dropOn(wrapper: VueWrapper, key: 'base' | 'ref', files: File[]): void {
  side(wrapper, key).element.dispatchEvent(dragEvent('drop', { files }));
}

/** A mounted panel with the references A, B (edit mode off), or with none. */
async function withRefs(refs = true) {
  const panel = await mountReady(holdFrames(fakeParamsStudio(), [A, B, C, D]));
  if (refs) {
    panel.store.emit({ kind: 'ref', ids: [A, B] });
    await nextTick();
  }
  return panel;
}

describe('the references head', () => {
  /** The head's children after the label: the two fixed slots, [edit | add], and what each holds. */
  const slots = (wrapper: VueWrapper) => {
    const head = wrapper.get('.c-refs-zone__head').element;
    return {
      order: [...head.children].map((child) => child.getAttribute('data-testid')),
      edit: wrapper.get('[data-testid="refs-slot-edit"]').element.children.length,
      add: wrapper.get('[data-testid="refs-slot-add"]').element.children.length,
    };
  };

  it('keeps both slots in their places while the edit toggle is not drawn, and with both buttons', async () => {
    const empty = await withRefs(false);
    expect(empty.wrapper.find('[data-testid="edit-toggle"]').exists()).toBe(false);
    // the label, then [edit | add]: the add button stays where it is with the toggle absent
    expect(slots(empty.wrapper)).toEqual({
      order: [null, 'refs-slot-edit', 'refs-slot-add'],
      edit: 0,
      add: 1,
    });
    cleanUp();

    const filled = await withRefs();
    await until(() => {
      expect(filled.wrapper.find('[data-testid="edit-toggle"]').exists()).toBe(true);
    });
    expect(slots(filled.wrapper)).toEqual({
      order: [null, 'refs-slot-edit', 'refs-slot-add'],
      edit: 1,
      add: 1,
    });
  });
});

describe('a full stack', () => {
  it('does not light for a new drop, and the keys that reach it say «Модель більше не бере»', async () => {
    const { wrapper, store, studio } = await withRefs(false);
    await cellOf(wrapper, 'Модель').trigger('click');
    await pickRow('Stub (no GPU)');
    store.emit({ kind: 'ref', ids: [A, B, C] });
    await nextTick();
    window.dispatchEvent(dragEvent('dragenter', { files: [picture('a.png')] }));
    await nextTick();
    // the Stub's mode edits from a base (its frame has the first reference's proportion), so the zone has both areas; the full stack refuses the reference one
    expect(targetTexts(wrapper)).toEqual([base(), w().web.features.compose.refs.full]);
    expect(refLabels(wrapper)).toHaveLength(3);
    expect(studio.uploaded).toHaveLength(0);

    // a frame the stack holds already is no new picture: it says where it is
    store.emit({ kind: 'ref', ids: [B] });
    await nextTick();
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.refs.alreadyIn(image(2)));
    // a frame it does not hold is refused, from the gallery too. The refusal's earlier toast still stands, and the same words take its
    // place in the stack, not the end: so the screen is cleared first, and the one toast then is this refusal's (no wait for a 5 s life)
    clearToasts();
    await nextTick();
    expect(toastTexts()).toEqual([]);
    store.emit({ kind: 'ref', ids: [D] });
    await until(() => {
      expect(toastTexts()).toEqual([w().web.features.compose.refs.full]);
    });
    expect(useDraftStore().refs.map((one) => one.id)).toEqual([A, B, C]);
  });
});

describe('a full stack and «База»', () => {
  it('takes a picture dropped on «База» (the old base joins the row, a circle past the limit dims) and refuses «Референс»', async () => {
    // Qwen's reference mode takes ten
    const ids = Array.from(
      { length: 10 },
      (_, index) => `frm_00000000${String(index).padStart(2, '0')}` as typeof A,
    );
    const { wrapper, store, studio } = await mountReady(holdFrames(fakeParamsStudio(), ids));
    store.emit({ kind: 'ref', ids });
    await until(() => {
      expect(refLabels(wrapper)).toHaveLength(10);
    });
    await dragFiles(wrapper, [picture('a.png')]);
    await until(() => {
      expect(targetTexts(wrapper)).toEqual([base(), w().web.features.compose.refs.full]);
    });

    dropOn(wrapper, 'ref', [picture('a.png')]);
    await nextTick();
    expect(refLabels(wrapper)).toHaveLength(10);
    expect(studio.uploaded).toHaveLength(0);

    await endDrag();
    await dragFiles(wrapper, [picture('b.png')]);
    dropOn(wrapper, 'base', [picture('b.png')]);
    await until(() => {
      expect(refLabels(wrapper)).toHaveLength(11);
    });
    expect(refLabels(wrapper).slice(0, 2)).toEqual([base(), image(2)]);
    expect(useDraftStore().refs[1]?.id).toBe(ids[0]);
    // the circle pushed past the count says so by its name, and none was dropped
    const over = wrapper
      .findAll('.c-refs-zone .c-ref-circles__circle')
      .map((one) =>
        (one.attributes('aria-label') ?? '').includes(w().web.widgets.cParamsPanel.refs.overLimit),
      );
    expect(over.filter(Boolean)).toHaveLength(1);
    expect(over.at(-1)).toBe(true);
  });
});

describe('one picture dragged to the references: base or reference', () => {
  it('hides the placed circles while the areas show, and brings them back when the drag ends', async () => {
    const { wrapper } = await withRefs();
    const circles = () => wrapper.get('.c-refs-zone__circles');
    expect(circles().attributes('inert')).toBeUndefined();

    await dragFiles(wrapper, [picture('a.png')]);
    expect(circles().attributes('inert')).toBeDefined();
    expect(wrapper.get('.c-refs-zone__head').attributes('inert')).toBeDefined();
    // they keep their place, so the areas keep the zone's height
    expect(refLabels(wrapper)).toEqual([image(1), image(2)]);

    await endDrag();
    expect(circles().attributes('inert')).toBeUndefined();
    expect(refLabels(wrapper)).toEqual([image(1), image(2)]);
  });

  it('turns edit mode on and makes a dropped file the base; «Скасувати» puts the row and the mode back', async () => {
    const { wrapper, studio } = await withRefs();
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('false');
    await dragFiles(wrapper, [picture('a.png')]);
    const file = picture('logo.png');
    dropOn(wrapper, 'base', [file]);
    await until(() => {
      expect(refLabels(wrapper)).toEqual([base(), image(2), image(3)]);
    });
    expect(studio.uploaded.map((one) => one.file)).toEqual([file]);
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('true');
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.frameTo(base()));

    undoLastToast();
    await until(() => {
      expect(refLabels(wrapper)).toEqual([image(1), image(2)]);
    });
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('false');
  });

  it('with edit mode on, a drop on «База» replaces the old base: it leaves the row, the other references stay', async () => {
    const { wrapper } = await withRefs();
    await toggle(wrapper).trigger('click');
    expect(refLabels(wrapper)).toEqual([base(), image(2)]);
    await dragFiles(wrapper, [picture('a.png')]);
    dropOn(wrapper, 'base', [picture('logo.png')]);
    const firstPicture = () =>
      wrapper.findAll('.c-refs-zone .c-ref-circles__picture').map((img) => img.attributes('src'));
    await until(() => {
      expect(firstPicture()[0]).toBe('blob:preview');
    });
    expect(refLabels(wrapper)).toHaveLength(2);
    expect(firstPicture()).toEqual(['blob:preview', `/files/${B}?w=256`]);
    expect(refLabels(wrapper)[0]).toBe(base());
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('true');
  });

  it('a drop on «Референс» joins the row, last, and leaves the mode as it was', async () => {
    const { wrapper } = await withRefs();
    await dragFiles(wrapper, [picture('a.png')]);
    dropOn(wrapper, 'ref', [picture('logo.png')]);
    await until(() => {
      expect(refLabels(wrapper)).toEqual([image(1), image(2), image(3)]);
    });
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('false');
    expect(wrapper.findAll('.c-refs-zone .c-ref-circles__picture').at(-1)?.attributes('src')).toBe(
      'blob:preview',
    );
  });

  it('makes a file dropped on an empty zone the base, edit mode on', async () => {
    const { wrapper } = await withRefs(false);
    await dragFiles(wrapper, [picture('a.png')]);
    expect(side(wrapper, 'base').exists()).toBe(true);
    dropOn(wrapper, 'base', [picture('logo.png')]);
    await until(() => {
      expect(refLabels(wrapper)).toEqual([base()]);
    });
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('true');
  });

  it('takes a carried frame on each area, and several carried frames as one area of references', async () => {
    const { wrapper } = await withRefs();
    const drop = async (key: 'base' | 'ref', carry: TestCarry): Promise<void> => {
      await until(() => {
        expect(side(wrapper, key).exists()).toBe(true);
      });
      carry.over(side(wrapper, key).element);
      await nextTick();
      carry.release();
      await nextTick();
    };
    await drop('base', carryIds([C]));
    expect(refLabels(wrapper)).toEqual([base(), image(2), image(3)]);
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('true');

    await drop('ref', carryIds([D]));
    expect(refLabels(wrapper)).toEqual([base(), image(2), image(3), image(4)]);
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('true');

    const many = carryIds([A, B]);
    await until(() => {
      expect(targetTexts(wrapper)).toEqual([
        `${w().web.widgets.cParamsPanel.refs.addZone}${image(5)}`,
      ]);
    });
    expect(side(wrapper, 'base').exists()).toBe(false);
    many.cancel();
  });
});

describe('the edges of a drop on «База»', () => {
  it('makes a base the parameters applied the user’s own, and only then says it is already the base', async () => {
    const { wrapper } = await withRefs();
    const draft = useDraftStore();
    draft.assign({ base: true, baseApplied: true });
    const release = async (): Promise<void> => {
      const carry = carryIds([A]);
      await until(() => {
        expect(side(wrapper, 'base').exists()).toBe(true);
      });
      carry.over(side(wrapper, 'base').element);
      carry.release();
      await nextTick();
    };
    await release();
    expect(draft.baseApplied).toBe(false);
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.frameTo(base()));
    await release();
    expect(toastTexts().at(-1)).toBe(w().common.alreadyBase);
  });
});
