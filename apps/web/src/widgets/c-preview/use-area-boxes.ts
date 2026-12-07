import { computed, ref, watch } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { spokenBoxes } from './area-boxes.ts';

import type { LayoutBox } from '@onart/contracts';
import type { Ref } from 'vue';
import type { BoxPlace } from './area-boxes.ts';
import type { AreaTool } from './mask-keys.ts';

/** What a box takes besides its place: its kind, its words and its colour (`undefined` clears the colour). */
type BoxFields = Partial<Pick<LayoutBox, 'kind' | 'words' | 'colour'>>;

/**
 * The layout boxes of the area mode (the «Рамки» tool): the list in the order drawn (a box's number is its place in it), the box whose card is
 * open and the one selected (it wears the handles). `limit` is the most boxes the panel's model takes. A box is drawn with no words, which its
 * card takes; one left with none is gone when the card closes, as it would tell the model nothing. Nothing here is a mask step, so the area's
 * undo does not walk it.
 */
function useAreaBoxes(limit: () => number) {
  const list = ref<LayoutBox[]>([]);
  const open = ref<number | null>(null);
  const selected = ref<number | null>(null);
  const count = computed(() => list.value.length);

  /** Takes `place` as a new box (a text one, its card open); refused with a toast once the limit is reached. */
  function add(place: BoxPlace): boolean {
    if (list.value.length >= limit()) {
      showToast({ text: w().web.widgets.cPreview.area.boxesFull(limit()) });
      return false;
    }
    list.value.push({ ...place, kind: 'text', words: '' });
    selected.value = list.value.length - 1;
    open.value = selected.value;
    return true;
  }

  /** Moves or resizes box `index`. */
  function place(index: number, to: BoxPlace): void {
    const box = list.value[index];
    if (box !== undefined) {
      list.value[index] = { ...box, ...to };
    }
  }

  /** Writes the fields of box `index` (its card's); `colour: undefined` takes the colour off. */
  function change(index: number, fields: BoxFields): void {
    const box = list.value[index];
    if (box !== undefined) {
      list.value[index] = { ...box, ...fields };
    }
  }

  /** Takes box `index` away; the numbers after it move up. */
  function remove(index: number): void {
    list.value.splice(index, 1);
    open.value = null;
    selected.value = null;
  }

  /** Selects box `index` and opens its card. */
  function show(index: number): void {
    selected.value = index;
    open.value = index;
  }

  /** Closes the card; a box with no words is taken away with it. */
  function close(): void {
    const index = open.value;
    if (index === null) {
      return;
    }
    if (list.value[index]?.words.trim() === '') {
      remove(index);
    }
    open.value = null;
  }

  /** Starts over from `boxes` (a visit begins, or another frame): nothing selected, no card. */
  function reset(boxes: readonly LayoutBox[]): void {
    list.value = boxes.map((box) => ({ ...box }));
    open.value = null;
    selected.value = null;
  }

  return {
    list,
    count,
    open,
    selected,
    add,
    place,
    change,
    remove,
    show,
    close,
    reset,
    /** The boxes that say something: what «Готово» hands on. */
    spoken: (): LayoutBox[] => spokenBoxes(list.value),
  };
}

/** The boxes of the area mode, as the layer and the card read them. */
export type AreaBoxes = ReturnType<typeof useAreaBoxes>;

/** What the boxes tool reads of the area mode and of the panel's model. */
interface BoxesToolEnv {
  source: {
    /** Whether the panel's model repaints an area. */
    paints: () => boolean;
    /** The most layout boxes the panel's model takes; 0: none. */
    boxLimit: () => number;
  };
  /** The tool the user chose. */
  tool: Ref<AreaTool>;
  /** The area mode is on. */
  on: Ref<boolean>;
  /** Nothing is painted. */
  empty: Readonly<Ref<boolean>>;
}

/**
 * The «Рамки» tool of the area mode: the boxes (`useAreaBoxes`) and what the bar reads of them. A press on another tool, or leaving the mode,
 * closes the card being written (a box with no words goes with it); the boxes themselves stay with the visit. `canPaint`: the model
 * repaints an area, so the brush, the eraser and the kinds stand; `boxLimit`: the most boxes it takes, none and the tool is not offered;
 * `sizing`: the tip's size stands in the bar (the boxes tool has none); `ready`: something is there to hand on, a painted area or a box
 * with words. `startTool` is the tool a fresh visit opens on: a model that only lays boxes out opens on them, one that paints on the brush.
 */
export function useBoxesTool({ source, tool, on, empty }: BoxesToolEnv) {
  const boxes = useAreaBoxes(source.boxLimit);
  const canPaint = computed(() => source.paints());
  const boxLimit = computed(() => source.boxLimit());
  const sizing = computed(() => canPaint.value && tool.value !== 'boxes');
  const ready = computed(
    () => !empty.value || boxes.list.value.some((box) => box.words.trim() !== ''),
  );
  watch(on, (now) => {
    if (!now) {
      boxes.close();
    }
  });
  watch(tool, () => {
    boxes.close();
  });
  return {
    /** The box list and its acts, which the mode also hands to the layer. */
    boxes,
    startTool: (): AreaTool => (canPaint.value || boxLimit.value === 0 ? 'brush' : 'boxes'),
    paints: (): boolean => canPaint.value,
    facts: { boxes, canPaint, boxLimit, sizing, ready },
  };
}
