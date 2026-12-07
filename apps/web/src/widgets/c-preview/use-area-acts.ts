import { w } from '../../shared/i18n/index.ts';
import { computed, onBeforeUnmount, ref } from 'vue';

import {
  ActEnded,
  DEAD_REASONS,
  nextRedo,
  recordAct,
  useActStore,
} from '../../shared/lib/index.ts';
import { pressAct } from '../../shared/ui/index.ts';

import type { FrameId } from '@onart/contracts';
import type { MaskStep } from '../../shared/ui/index.ts';
import type { AreaLayer } from './area-layer.ts';
import type { Ref } from 'vue';

/** What the journal's wiring of the area mode reads of the viewer. */
export interface AreaActsSource {
  /** The mask layer (the stage's overlay): its steps are what the rows seek. */
  layer: Ref<AreaLayer | null>;
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The frame's name, said in the rows' tooltips. */
  name: () => string | undefined;
}

/** The row's words by the kind of step. */
const WORDS: Readonly<Record<MaskStep['kind'], string>> = {
  get stroke() {
    return w().common.areaActWords.stroke;
  },
  get line() {
    return w().common.areaActWords.line;
  },
  get erase() {
    return w().common.areaActWords.erase;
  },
  get clear() {
    return w().common.areaActWords.cleared;
  },
  get retag() {
    return w().common.areaActWords.retag;
  },
};

/**
 * The layer's step count as the journal's rows know it: absolute (the steps in force plus the steps the layer's 100-step bound folded into
 * its base), so a fold never shifts a row. `move` is what a row's flip does: the layer goes from `before` to `after` steps, if it stands at
 * `before` and is the layer the row was made on (a dropped layer ends the row as gone, a changed count as superseded).
 */
function stepCounter(layer: Ref<AreaLayer | null>) {
  /** The layer this counter knows: a new number is a new layer, and the rows of the old one can no longer seek. */
  let generation = 0;
  let folds = 0;
  const count = (inForce: number): number => inForce + folds;
  const absolute = (): number => count(layer.value?.steps ?? 0);
  return {
    absolute,
    count,
    /** The generation a row made now belongs to. */
    generation: (): number => generation,
    /** The layer's bound folded one more step into its base. */
    folded: (): void => {
      folds += 1;
    },
    /** The layer is gone: the rows made so far end, and the counts start again. */
    reset: (): void => {
      generation += 1;
      folds = 0;
    },
    move: (layerAt: number, before: number, after: number): void => {
      const current = layer.value;
      if (layerAt !== generation || current === null) {
        throw new ActEnded(DEAD_REASONS.gone);
      }
      if (absolute() !== before || after < folds) {
        throw new ActEnded(DEAD_REASONS.superseded);
      }
      current.seek(after - folds);
      // a stroke being drawn holds the layer: the flip did nothing, and the row stays as it was
      if (absolute() !== after) {
        throw new Error('The painted area is busy');
      }
    },
  };
}

/** ↶: the journal's undo, as Ctrl+Z (fenced inside the visit). */
const pressUndo = (): void => {
  void pressAct('undo');
};

/** ↷: the journal's redo, as Ctrl+Y. */
const pressRedo = (): void => {
  void pressAct('redo');
};

/** What a row of the visit is about. */
interface RowOf {
  group: string;
  frame: FrameId;
  name: string | undefined;
}

type Counter = ReturnType<typeof stepCounter>;

/** A step the layer committed becomes a quiet row of the visit: its undo takes the step off the layer, its redo puts it back. */
function recordStep(steps: Counter, row: RowOf, step: MaskStep): void {
  const [layerAt, at] = [steps.generation(), steps.count(step.steps)];
  recordAct({
    label: WORDS[step.kind],
    group: row.group,
    frames: [row.frame],
    detail: row.name,
    quiet: true,
    undo: () => {
      steps.move(layerAt, at, at - 1);
    },
    redo: () => {
      steps.move(layerAt, at - 1, at);
    },
  });
}

/**
 * The visit ends and keeps its strokes: its rows go, and one row «Ділянку намальовано» stands for what is in force (none when nothing is).
 * Its undo takes the layer back to `from` steps (where the visit began), its redo to where it ended. Returns the row's id, or null.
 */
function foldVisit(steps: Counter, row: RowOf, from: number): string | null {
  const [layerAt, to] = [steps.generation(), steps.absolute()];
  return useActStore().fold(row.group, {
    label: w().common.areaActWords.painted,
    frames: [row.frame],
    detail: row.name,
    undo: () => {
      steps.move(layerAt, to, from);
    },
    redo: () => {
      steps.move(layerAt, from, to);
    },
  });
}

/**
 * What ↶ and ↷ may take while the visit `group` lasts: ↶ the journal's own answer (`canUndo`, fenced inside the visit, live), ↷ only the
 * visit's next redo.
 */
function useVisitFlips(group: Ref<string | null>) {
  const store = useActStore();
  const canUndo = computed(() => group.value !== null && store.canUndo);
  const canRedo = computed(
    () => group.value !== null && nextRedo(store.rows)?.group === group.value,
  );
  return { canUndo, canRedo };
}

/**
 * The area mode's acts in the action history: each committed step of the mask layer (a stroke, a line, an erase, a clear) is a quiet row of
 * the visit's group, and the layer is the data: a row's undo and redo seek the layer to its step count (`stepCounter`).
 *
 * A visit (`begin`) fences Ctrl+Z and the bar's ↶ inside its rows; the popover's rows still walk anywhere. It ends by `fold` («Готово»: the
 * group goes and the hand-off records its own row) or `end` (Esc, the overlay's button: one row «Ділянку намальовано» if anything stayed
 * in force, which takes the visit's strokes off the kept layer and puts them back), or by `drop` when the layer goes (another frame,
 * a closed viewer, a fresh mask: no row, and the rows of the kept strokes die).
 *
 * `canUndo` and `canRedo` answer for the bar's ↶ and ↷ live (they follow the rows and the clock of the rows that expire); `undo` and `redo`
 * press the journal as Ctrl+Z and Ctrl+Y do.
 */
export function useAreaActs(source: AreaActsSource) {
  const store = useActStore();
  const group = ref<string | null>(null);
  const steps = stepCounter(source.layer);
  const clock = useVisitFlips(group);
  let visits = 0;
  /** Steps in force when the visit began (the layer may hold the strokes of an earlier one). */
  let from = 0;
  /** The rows «Ділянку намальовано» of this layer: they die with it. */
  let kept: string[] = [];

  /** The visit is over (its group is folded or gone): the fence lifts. */
  function finish(): void {
    group.value = null;
    store.setFence(null);
  }

  /** The mode was entered: a group for its rows, the fence for the keys. `fresh` says the layer is new (it starts at no steps). */
  function begin(fresh: boolean): void {
    if (group.value !== null) {
      return;
    }
    visits += 1;
    group.value = `area-${String(visits)}`;
    from = fresh ? 0 : steps.absolute();
    store.setFence(group.value);
  }

  /** A step the layer committed: a row of the visit. */
  function onStep(step: MaskStep): void {
    if (step.folded) {
      steps.folded();
    }
    const open = source.frameId();
    if (group.value === null || open === null) {
      return;
    }
    recordStep(steps, { group: group.value, frame: open, name: source.name() }, step);
  }

  /** «Готово»: the visit's rows go, the hand-off's own row stands for the area. */
  function fold(): void {
    if (group.value !== null) {
      store.fold(group.value);
      finish();
    }
  }

  /** A cancel that keeps the strokes (Esc, the overlay's button): one row for what the visit left in force, none when nothing is. */
  function end(): void {
    const visit = group.value;
    const open = source.frameId();
    if (visit === null) {
      return;
    }
    const row =
      open === null
        ? null
        : foldVisit(steps, { group: visit, frame: open, name: source.name() }, from);
    if (row !== null) {
      kept.push(row);
    }
    finish();
  }

  /** The layer is gone (another frame, a closed viewer, a fresh mask): the visit's rows go without a row, and the rows of its strokes die. */
  function drop(): void {
    fold();
    kept.forEach((id) => {
      store.markDead(id, DEAD_REASONS.gone);
    });
    kept = [];
    steps.reset();
  }

  onBeforeUnmount(drop);

  return {
    canUndo: clock.canUndo,
    canRedo: clock.canRedo,
    begin,
    onStep,
    fold,
    end,
    drop,
    undo: pressUndo,
    redo: pressRedo,
  };
}
