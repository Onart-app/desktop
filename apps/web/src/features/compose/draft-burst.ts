import { watch } from 'vue';

import { recordAct, swapFlips, useActStore } from '../../shared/lib/index.ts';
import { snapshotParams } from './frame-params.ts';
import { w } from '../../shared/i18n/index.ts';

import type { ActFlip } from '../../shared/lib/index.ts';
import type { DraftParams } from './frame-params.ts';

/** The fields of the panel that enter the action history, one row per burst of changes: never the prompt, which keeps its field's own Ctrl+Z. */
const BURST_KEYS = [
  'modelId',
  'profileKey',
  'aspect',
  'size',
  'sizeLocked',
  'sizeRatio',
  'sizeBase',
  'sizeLong',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'params',
  'images',
  'loras',
  'negative',
  'negativeOn',
  'style',
  'seedFixed',
  'count',
  'transparent',
] as const;

/** A key of the panel the history watches. */
export type BurstKey = (typeof BURST_KEYS)[number];

/** The watched fields of the draft, as plain values. */
export type BurstValues = Pick<DraftParams, Exclude<BurstKey, 'count'>> & { count: number };

/** What each key is called in a row's label; the size's five keys are one word. */
const burstWords = (): Readonly<Record<BurstKey, string>> => {
  const field = w().web.features.compose.field;
  return {
    modelId: w().common.modelNoun,
    profileKey: field.profile,
    aspect: field.size,
    size: field.size,
    sizeLocked: field.size,
    sizeRatio: field.size,
    sizeBase: field.size,
    sizeLong: field.size,
    steps: field.steps,
    cfg: 'CFG',
    sampler: field.sampler,
    scheduler: field.scheduler,
    params: field.modelParams,
    images: field.images,
    loras: w().common.lora,
    negative: field.negative,
    negativeOn: field.negative,
    style: field.style,
    seedFixed: field.seed,
    count: field.count,
    transparent: field.transparent,
  };
};

/** Without a change for this long a burst is over and the next change is a row of its own. */
export const BURST_IDLE_MS = 5000;

/** The label of a row that holds these keys: «Параметри: розмір, кроки». */
function burstLabel(keys: Iterable<BurstKey>): string {
  const words = burstWords();
  return w().web.features.compose.burstRow(
    [...new Set([...keys].map((key) => words[key]))].join(', '),
  );
}

/** A copy of the values that shares nothing with the draft (its LoRAs and size are mutated in place). */
function cloneValues<T extends Partial<BurstValues>>(values: T): T {
  const out: Partial<BurstValues> = { ...values };
  if (out.loras !== undefined) {
    out.loras = out.loras.map((lora) => ({ ...lora }));
  }
  if (out.size !== undefined && out.size !== null) {
    out.size = { ...out.size };
  }
  if (out.images !== undefined) {
    out.images = Object.fromEntries(
      Object.entries(out.images).map(([name, list]) => [name, list.map((ref) => ({ ...ref }))]),
    );
  }
  if (out.params !== undefined) {
    out.params = { ...out.params };
  }
  return out as T;
}

/** The watched fields of `state` as a snapshot that shares nothing with it. */
function burstValuesOf(state: BurstValues): BurstValues {
  return cloneValues(
    Object.fromEntries(BURST_KEYS.map((key) => [key, state[key]])) as unknown as BurstValues,
  );
}

/** The keys whose values differ between two snapshots. */
function changedKeys(a: BurstValues, b: BurstValues): BurstKey[] {
  return BURST_KEYS.filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]));
}

/** `values` reduced to `keys`. */
function pickKeys(values: BurstValues, keys: readonly BurstKey[]): Partial<BurstValues> {
  return cloneValues(Object.fromEntries(keys.map((key) => [key, values[key]])));
}

/** How many programmatic writers are running: while any is, a change is not the user's. */
let quietDepth = 0;

/**
 * Runs a programmatic write of the draft (a start-up model, the seed the studio drew, a frame's parameters, an act's own undo): the
 * panel's burst watch takes it as the new state without making a row. Every writer that is not the user's hand calls it.
 */
export function quiet<T>(write: () => T): T {
  quietDepth += 1;
  try {
    return write();
  } finally {
    quietDepth -= 1;
  }
}

/** The open burst: its row, the values its keys had before the first change, and when the last change came. */
interface Burst {
  id: string;
  /** The workspace whose panel the row belongs to: a change in another panel never joins it. */
  panel: string | null;
  before: Partial<BurstValues>;
  lastAt: number;
}

/**
 * The panel's burst row. `observe(now)` is called by a sync watch with the draft's watched values after each change:
 * a change while `quiet` runs is absorbed; any other opens a row of the history, or joins the open one when that row is still the
 * newest, still done, and the last change was under {@link BURST_IDLE_MS} ago (so any other act, a flip, or a pause closes it). The row's
 * flips swap only the keys that changed in the burst: undo reads them now and writes the values they had before, redo writes what undo read.
 */
function createBurst(
  read: () => BurstValues,
  pin: () => BurstValues,
  panelId: () => string | null,
  clock: () => number = () => Date.now(),
) {
  let last = cloneValues(read());
  let burst: Burst | null = null;

  /** The open burst: its row is still the newest, still done, and its last change is recent. */
  const openBurst = (): Burst | null => {
    const newest = useActStore().rows.at(-1);
    return burst !== null &&
      burst.panel === panelId() &&
      newest?.id === burst.id &&
      newest.state === 'done' &&
      clock() - burst.lastAt < BURST_IDLE_MS
      ? burst
      : null;
  };

  /** Opens a row for the keys that just changed; their values before are `last`'s. */
  function begin(changed: readonly BurstKey[]): Burst {
    const before = pickKeys(last, changed);
    const made: Burst = { id: '', panel: panelId(), before, lastAt: clock() };
    // the row belongs to the panel it was made in: its undo never writes into the panel of another workspace
    const panel = pin();
    const flips = swapFlips<Partial<BurstValues>>(before, {
      read: () => pickKeys(burstValuesOf(panel), Object.keys(before) as BurstKey[]),
      write: (values) => {
        quiet(() => {
          Object.assign(panel, cloneValues(values));
        });
      },
    });
    made.id = recordAct({ label: burstLabel(changed), mark: 'prompt', ...flips });
    return made;
  }

  return {
    /** Takes the draft's watched values after a change. */
    observe(now: BurstValues): void {
      const changed = quietDepth > 0 ? [] : changedKeys(last, now);
      if (changed.length > 0) {
        const current = openBurst();
        if (current === null) {
          burst = begin(changed);
        } else {
          for (const key of changed) {
            if (!(key in current.before)) {
              Object.assign(current.before, pickKeys(last, [key]));
            }
          }
          current.lastAt = clock();
          useActStore().amend(current.id, {
            label: burstLabel(Object.keys(current.before) as BurstKey[]),
          });
        }
      }
      last = cloneValues(now);
    },
  };
}

/**
 * Starts the burst row for a draft `state` (called once, by the draft store): a sync watch of the watched fields feeds {@link createBurst},
 * and the flips write back into `state`. Programmatic writers wrap their writes in {@link quiet}.
 */
export function watchBurst(
  state: BurstValues,
  pin: () => BurstValues,
  panelId: () => string | null,
): void {
  const burst = createBurst(() => burstValuesOf(state), pin, panelId);
  watch(
    () => burstValuesOf(state),
    (now) => {
      burst.observe(now);
    },
    { flush: 'sync' },
  );
}

/** A draft that can hand out the panel it shows now as an object of its own: the store (`pinned`). */
interface PinnableDraft {
  pinned: () => DraftParams;
}

/**
 * The «Скасувати» of an act that changed the draft's fields under `keys` (a frame's parameters, a new base, a circle moved to or from the base):
 * `before` is what they held (`snapshotParams`); undo puts it back and keeps what stood, redo puts that again (`swapFlips`), each under `quiet`,
 * so the panel's burst row takes no second row for the act. The flips belong to the panel the act was made in (`pinned`).
 */
export function draftFlips(
  draft: PinnableDraft,
  keys: readonly (keyof DraftParams)[],
  before: Partial<DraftParams>,
): { undo: ActFlip; redo: ActFlip } {
  const panel = draft.pinned();
  return swapFlips<Partial<DraftParams>>(before, {
    read: () => snapshotParams(panel, keys),
    write: (value) => {
      quiet(() => {
        Object.assign(panel, value);
      });
    },
  });
}
