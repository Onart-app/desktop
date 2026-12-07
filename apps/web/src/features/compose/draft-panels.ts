import { ref, shallowReactive } from 'vue';

import { quiet } from './draft-burst.ts';

import type { DraftRef } from './draft-logic.ts';

/** What the draft's persistence knows of a panel it put aside: whether the studio holds it as the text `clean` (`kept`), or it was never read (it is read again on return). */
export interface PanelNote {
  readonly kept: boolean;
  readonly clean: string | null;
}

/** What a draft holds that belongs to a panel: all but `waiting`, which is the persistence's own and follows the page, not the panel. */
type PanelValues<S extends { waiting: boolean }> = Omit<S, 'waiting'>;

/** One workspace's panel put aside while another shows: everything the panel held, and what its persistence knew. */
interface Panel<S extends { waiting: boolean }> {
  readonly values: PanelValues<S>;
  readonly note: PanelNote;
}

/** What a panel holds that may own an object URL: its references and the pictures of its named inputs. */
interface HeldPictures {
  readonly refs: readonly DraftRef[];
  readonly images?: Readonly<Record<string, readonly DraftRef[]>>;
}

/** The pictures one panel holds: its references, then each named input's. */
const picturesOf = (panel: HeldPictures): readonly DraftRef[] => [
  ...panel.refs,
  ...Object.values(panel.images ?? {}).flat(),
];

/** The values of a panel out of a whole draft. */
function panelValuesOf<S extends { waiting: boolean }>(draft: S): PanelValues<S> {
  return Object.fromEntries(
    Object.entries(draft).filter(([key]) => key !== 'waiting'),
  ) as PanelValues<S>;
}

/**
 * The panels of the draft store: `state` is the panel of the workspace shown (`panelId`), and the panels of the other workspaces
 * opened in this page wait aside, each as it was left. `show` swaps them, so nothing of one panel reaches another; the session's panel,
 * which is never written to the studio, lives only here until `forget` takes it away at the session's end. `fresh` answers a clean draft.
 */
export function createPanels<S extends HeldPictures & { waiting: boolean }>(
  state: S,
  fresh: () => S,
) {
  /** The workspace whose panel `state` is; null until the first is known, and after `forget` took the panel it held. */
  const panelId = ref<string | null>(null);
  /** The panels of the other workspaces, as they were left. */
  const aside = shallowReactive(new Map<string, Panel<S>>());

  /** Where the values of workspace `id`'s panel are now: the live state when it shows, the panel put aside, or null when it is gone. */
  function valuesAt(id: string | null): Partial<S> | null {
    if (id === panelId.value) {
      return state;
    }
    return ((id === null ? undefined : aside.get(id)?.values) as Partial<S> | undefined) ?? null;
  }

  /**
   * The panel shown now as an object that stays its own: reads and writes go to that workspace's panel wherever it is (shown, or aside
   * while another shows), and to nothing once it is gone. What starts an act or a call that ends later (an undo, the assistant's answer)
   * holds this, so a switch of workspace in between never moves its writes into another panel.
   */
  function pinned(): S {
    const id = panelId.value;
    const gone = fresh();
    return new Proxy(state, {
      get: (_target, key) => (valuesAt(id) ?? gone)[key as keyof S] as unknown,
      set: (_target, key, value: unknown) => {
        const at = valuesAt(id);
        if (at !== null) {
          Object.assign(at, { [key]: value });
        }
        return true;
      },
    });
  }

  /** Every picture some panel holds, shown or aside: the object URLs of uploaded ones are alive while any does. */
  const heldRefs = (): readonly DraftRef[] => [
    ...picturesOf(state),
    ...[...aside.values()].flatMap((panel) => picturesOf(panel.values as HeldPictures)),
  ];

  /**
   * Shows the panel of workspace `id`: the shown one goes aside with `leaving` (what its persistence knows), and `id`'s comes back as it
   * was left (its note is answered), or a clean one starts (answers null). The first panel ever shown keeps what was typed before its
   * workspace was known. A programmatic write: no row of the action history.
   */
  function show(id: string, leaving: PanelNote): PanelNote | null {
    const first = panelId.value === null;
    if (panelId.value !== null) {
      aside.set(panelId.value, { values: panelValuesOf(state), note: leaving });
    }
    panelId.value = id;
    const back = aside.get(id);
    aside.delete(id);
    if (back === undefined && first) {
      return null;
    }
    quiet(() => {
      Object.assign(state, back?.values ?? panelValuesOf(fresh()));
    });
    return back?.note ?? null;
  }

  /** A workspace is gone (the session ended): its panel goes with it, aside or shown (the shown one is cleared and belongs to none). */
  function forget(id: string): void {
    aside.delete(id);
    if (panelId.value === id) {
      quiet(() => {
        Object.assign(state, panelValuesOf(fresh()));
      });
      panelId.value = null;
    }
  }

  return { panelId, pinned, heldRefs, show, forget };
}
