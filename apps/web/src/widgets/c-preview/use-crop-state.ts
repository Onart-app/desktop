import { computed, ref } from 'vue';

import {
  effectOf,
  isEnlarged,
  isUntouched,
  marginsOf,
  pastLimits,
  scalePicture,
  startCrop,
  typeSize,
} from '../../shared/lib/index.ts';

import type { GrowModel } from '../../features/frame-actions/index.ts';
import type { CropAnchor, CropState } from '../../shared/lib/index.ts';

/** What the crop tool's state reads of the viewer. */
interface CropStateSource {
  /** The open picture's own pixel size. */
  size: () => { width: number; height: number };
  /** The model that draws a margin, or null. */
  grower: () => GrowModel | null;
}

/**
 * What the crop tool holds while it is on: the frame and the picture's place under it (`state`), the typed sizes' ratio link and anchor,
 * the redraw choice of an enlarged picture, and what these amount to (the margins, what applying does, whether a model must be asked).
 * The frame and the typed fields are one state: typing moves the frame by the anchor, a drag rewrites the fields.
 */
export function useCropState(source: CropStateSource) {
  const state = ref<CropState>(startCrop({ width: 1, height: 1 }));
  /** The shape of the frame is kept while the link is pressed: width over height at the press. */
  const locked = ref(false);
  const anchor = ref<CropAnchor>('c');
  /** The redraw choice of an enlarged picture, asked once per visit; undefined: not asked yet. */
  const redraw = ref<boolean | undefined>(undefined);
  let ratio = 1;

  const canGrow = computed(() => source.grower() !== null);
  const view = computed(() => ({ size: source.size(), grow: canGrow.value }));
  const untouched = computed(() => isUntouched(state.value, source.size()));
  const effect = computed(() => effectOf(state.value, source.size()));
  const margins = computed(() => marginsOf(state.value, source.size()));
  /** The new frame is past what the model draws in one pass: the margin is drawn smaller. */
  const past = computed(
    () => effect.value.grow && pastLimits(state.value.frame, source.grower()?.limits),
  );
  /** The picture is enlarged with no margin and a model could redraw it: the choice is asked once. */
  const mustAsk = computed(
    () =>
      !effect.value.grow && isEnlarged(state.value) && canGrow.value && redraw.value === undefined,
  );

  /** The frame is typed `width` × `height`; the link keeps the shape the frame had when it was pressed. */
  function typed(width: number, height: number, by: 'width' | 'height'): void {
    let next = { width, height };
    if (locked.value && by === 'width') {
      next = { width, height: Math.max(1, Math.round(width / ratio)) };
    } else if (locked.value) {
      next = { width: Math.max(1, Math.round(height * ratio)), height };
    }
    state.value = typeSize(state.value, view.value, next, anchor.value);
  }

  return {
    state,
    locked,
    anchor,
    redraw,
    canGrow,
    untouched,
    effect,
    margins,
    past,
    mustAsk,
    /** Back to the start: the frame the whole picture, nothing chosen. */
    reset: (): void => {
      state.value = startCrop(source.size());
      locked.value = false;
      anchor.value = 'c';
      redraw.value = undefined;
    },
    /** The layer's drag: the state as it is now. */
    setState: (next: CropState): void => {
      state.value = next;
    },
    /** The picture scaled by `factor` about the frame's centre (Alt+wheel). */
    scaleBy: (factor: number): void => {
      state.value = scalePicture(state.value, view.value, factor);
    },
    /** The anchor chosen: where the old picture stands on the canvas the typed sizes make. */
    setAnchor: (next: CropAnchor): void => {
      anchor.value = next;
    },
    /** The ratio link pressed: the frame's own shape is kept from now. */
    toggleLock: (): void => {
      const { frame } = state.value;
      ratio = frame.width / frame.height;
      locked.value = !locked.value;
    },
    typeWidth: (width: number): void => {
      typed(width, state.value.frame.height, 'width');
    },
    typeHeight: (height: number): void => {
      typed(state.value.frame.width, height, 'height');
    },
  };
}
