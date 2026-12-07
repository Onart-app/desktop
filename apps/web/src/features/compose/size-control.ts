import { computed } from 'vue';

import { freeSideRange, profileSize, sideRange, tileOf } from '@onart/contracts';

import { useFramePreview } from './frame-preview.ts';
import { useSizeContext } from './size-context.ts';
import {
  currentSize,
  heldRatio,
  moveSide,
  pressTile,
  resetSize,
  setLocked,
  shapeChosen,
} from './size.ts';

import type { Side, Size, SizeContext, SizeState } from './size.ts';

/** The range a width or height slider moves in, and its step. */
interface SliderSpan {
  min: number;
  max: number;
  step: number;
}

/**
 * The state of an edit's size shown whole: the size the job renders, locked at the tile of the first reference's own shape (the
 * rendered size is on the node's 32 grid and may miss the tile by a few pixels), or at its own ratio when no tile has it.
 */
function editSeed(
  draft: ReturnType<typeof useSizeContext>['draft'],
  { shown, shape }: { shown: Size; shape: Size },
  aspects: readonly string[],
  at: SizeContext,
): SizeState {
  const aspect = tileOf(shape, aspects, at.limits) ?? tileOf(shown, aspects, at.limits);
  return aspect === undefined
    ? {
        aspect: draft.aspect,
        size: shown,
        locked: true,
        ratio: shown.width / shown.height,
        base: null,
        long: draft.sizeLong,
      }
    : {
        aspect,
        size: shown,
        locked: true,
        ratio: null,
        base: draft.sizeBase,
        long: draft.sizeLong,
      };
}

/**
 * The state of an untouched edit (no tile pressed, no side moved, proportions locked): the size the studio gives the frame. Undefined outside an
 * edit, before the studio has answered, and once the size was touched; never when the size is `fixed` by a painted area: the base's own
 * size shows whatever shape was chosen before.
 */
function seedOf(
  composer: ReturnType<typeof useSizeContext>['composer'],
  draft: ReturnType<typeof useSizeContext>['draft'],
  preview: ReturnType<typeof useFramePreview>,
  at: SizeContext | undefined,
): SizeState | undefined {
  const shown = preview.current.value;
  if (!preview.fromRef.value || at === undefined || shown === undefined) {
    return undefined;
  }
  if (!preview.fixed.value && shapeChosen(draft.sizeState(), draft.ratioPicked)) {
    return undefined;
  }
  const sizes = { shown, shape: preview.refShape.value ?? shown };
  return editSeed(draft, sizes, composer.info.value?.aspects ?? [], at);
}

/**
 * An untouched edit whose base's size is not known yet: the row waits instead of reading the draft's own default. It stops waiting
 * when the studio refused to size the base: the row then shows the draft's size, as it does outside an edit.
 */
function waitsForBase(
  preview: ReturnType<typeof useFramePreview>,
  draft: ReturnType<typeof useSizeContext>['draft'],
): boolean {
  return (
    preview.fromRef.value &&
    preview.current.value === undefined &&
    !preview.failed.value &&
    (preview.fixed.value || !shapeChosen(draft.sizeState(), draft.ratioPicked))
  );
}

/**
 * The span of `side`'s slider: the sides the partner's limits allow at the held ratio, those whose frame holds no more than the
 * model's pixels (`null`: unlocked, each side on its own, up to what the partner's current value leaves of the pixels).
 */
export function sliderSpan(
  side: Side,
  at: SizeContext | undefined,
  ratio: number | null,
  partner: number,
): SliderSpan {
  if (at === undefined) {
    return { min: 0, max: 0, step: 1 };
  }
  const range =
    ratio === null ? freeSideRange(partner, at.limits) : sideRange(side, ratio, at.limits);
  return { ...range, step: 1 };
}

/**
 * «Ширина | Висота»: the draft's size as the two sliders and the lock between them show it. The
 * row exists only for a model that declares `limits` (`available`): the sides run from `minSide` to
 * `maxSide` in whole pixels. Locked (the default) a slider moves the other side by the held ratio,
 * and its range is the values whose partner stays inside the limits; unlocked each side moves on its own.
 * `width` and `height` are writable: a set goes through `moveSide`. `own` is the profile's own size at
 * the chosen ratio (what a double-click on a slider restores), `lit` the ratio tile to light (none while
 * unlocked or while a custom ratio is held), `chooseAspect` a pressed tile (the shape changes on the sliders' long side,
 * locked again; `pressTile`), `toggleLock` the lock button, `resetSide` a slider's reset (the profile's own size, the area again).

 * In an edit (the picked mode takes its shape from the first reference) the controls act as outside one, from the shape the job renders:
 * until a tile is pressed or a side is moved, the sides show the size the studio gives the frame (`generate.size`) and the tile of that
 * shape is lit (none when the base has a ratio of its own); the first move starts from there. Once a shape is chosen
 * (`shapeChosen`) the job renders it, at the «Розмір». With a painted area on the base (`fixed`) the sides show the base's own size and the
 * controls stand still.
 */
export function useSizeControl() {
  const { composer, draft, context, profileBase } = useSizeContext();
  const preview = useFramePreview();
  const available = computed(() => context.value !== undefined);

  const seed = computed(() => seedOf(composer, draft, preview, context.value));
  const waiting = computed(() => available.value && waitsForBase(preview, draft));
  /** What the controls read and move: the seed of an untouched edit, else the draft. */
  const state = (): SizeState => seed.value ?? draft.sizeState();
  const now = computed(() => context.value && currentSize(state(), context.value));
  const own = computed(() => {
    const at = context.value;
    const base = profileBase.value;
    return at === undefined || base === undefined
      ? undefined
      : profileSize(draft.aspect, base, at.limits);
  });

  const spanOf = (side: Side): SliderSpan =>
    sliderSpan(
      side,
      context.value,
      draft.sizeLocked ? heldRatio(state()) : null,
      (side === 'width' ? now.value?.height : now.value?.width) ?? 1,
    );
  const spans = computed(() => ({ width: spanOf('width'), height: spanOf('height') }));

  /** The profile's own size and «Розмір», locked at the tile on screen. */
  function restoreOwn(at: SizeContext): void {
    const base = profileBase.value ?? at.longSide;
    draft.applySize(resetSize(draft.aspect, base === at.longSide ? null : base));
  }

  const sideModel = (side: Side) =>
    computed({
      get: () => now.value?.[side] ?? 0,
      set: (value: number) => {
        const at = context.value;
        if (at === undefined) {
          return;
        }
        // every input sets the long side, also one that lands on the profile's own size (`moveSide`)
        draft.applySize(moveSide(state(), at, side, value));
        // in an edit a side's move is a shape of its own, also one that lands on the profile's own size
        draft.ratioPicked = draft.ratioPicked || preview.fromRef.value;
      },
    });

  /** The slider's reset (a double-click, Backspace): locked at a tile it brings the profile's own size and «Розмір» whole, the area again. */
  function resetSide(): void {
    const at = context.value;
    if (at !== undefined && draft.sizeLocked && draft.sizeRatio === null) {
      restoreOwn(at);
    }
  }

  /** The ratio tile that is lit: the chosen one while the proportions are locked at it; in an untouched edit the base's own shape, when a tile has it. */
  const lit = computed(() => {
    if (waiting.value) {
      return '';
    }
    const held = state();
    return held.locked && held.ratio === null ? held.aspect : '';
  });

  /** A pressed ratio tile: the shape changes, never the base (`pressTile`); locked again. In an edit it is the own pick from then on. */
  function chooseAspect(aspect: string): void {
    const at = context.value;
    draft.applySize(at === undefined ? resetSize(aspect) : pressTile(state(), at, aspect));
    draft.ratioPicked = preview.fromRef.value;
  }

  function toggleLock(): void {
    const at = context.value;
    if (at !== undefined) {
      draft.applySize(
        setLocked(state(), at, composer.info.value?.aspects ?? [], !draft.sizeLocked),
      );
    }
  }

  return {
    available,
    /** A painted area fixes the frame at the base's size: the controls show it and refuse every change. */
    fixed: preview.fixed,
    waiting,
    locked: computed(() => draft.sizeLocked),
    width: sideModel('width'),
    height: sideModel('height'),
    spans,
    own,
    lit,
    chooseAspect,
    toggleLock,
    resetSide,
  };
}
