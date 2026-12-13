import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';

import { useDiscarding } from './discarding.ts';
import { useFingerSelection } from './finger-selection.ts';
import { usePutBack } from './put-back.ts';
import {
  clickSelection,
  EMPTY_SELECTION,
  heirsOf,
  pruneSelection,
  selectionOf,
  targetsOf,
} from './selection.ts';

import type { MaskRef } from './mask.ts';
import type { ClickModifiers, Selection } from './selection.ts';
import type { AreaKind, CardId, FrameId, LayoutBoxes, ModelId, ProjectId } from '@onart/contracts';

/**
 * What the gallery asks the rest of the studio to do with frames. The parameters panel takes
 * `ref`, `image`, `prompt`, `params`, `on-model`, `describe`, `edit`, `masked`, `variants`, `detail` (they need the generation parameters) and `install-model`; the preview
 * takes `open`, `comment`, `inpaint` and `crop`; the studio page takes `open-in-project` and `open-card`; the gallery itself answers `purge`, `move` (it asks, or shows the list of projects) and `show`. It emits them and does nothing else with them.
 */
export type FrameIntent =
  /** Open the preview on `id`; its ← / → neighbours are `useFrameStore().order`. With `against` it opens the comparison of `id` (A) and `against` (B). */
  | { kind: 'open'; id: FrameId; against?: FrameId; card?: true }
  /** Open the viewer on `card`, a card of a request whose first frame is still in the making (its pending tile); the studio page answers it. */
  | { kind: 'open-card'; card: CardId }
  /** Open the project `projectId` with the tile of the card `card` in view («Відкрити в колекції»); the studio page answers it. */
  | { kind: 'open-in-project'; card: CardId; projectId: ProjectId }
  /** Use the frames as references («У референси»). */
  | { kind: 'ref'; ids: readonly FrameId[] }
  /** Use the frames as the pictures of a named input of the panel's model (`control`, `style`: «Як контроль»); the parameters panel answers. */
  | { kind: 'image'; name: string; ids: readonly FrameId[] }
  /** Put the frame's prompt into the prompt field («Промт у поле»). */
  | { kind: 'prompt'; id: FrameId }
  /** Put every generation parameter of the frame into the panel, starting nothing («Застосувати параметри»). */
  | { kind: 'params'; id: FrameId }
  /** Ask the frame's request again on `model` at once («Той самий кадр на іншій моделі»): the frame's seed, project and thread, the panel's draft untouched; the parameters panel sends it. */
  | { kind: 'on-model'; id: FrameId; model: ModelId }
  /** Read the frame's picture back into a prompt and put it into the prompt field («Промт із зображення»). */
  | { kind: 'describe'; id: FrameId }
  /** Edit the frame: it goes to the references and the prompt field waits for the instruction. */
  | { kind: 'edit'; id: FrameId }
  /** The viewer confirmed a painted area and/or layout boxes on the frame: it becomes the base of an edit with the mask (`null`: boxes alone) and the boxes, and the prompt waits for the instruction («Правити ділянку», «Рамки»); the panel answers. `name` is the frame's, said in the toast and the history row. */
  | { kind: 'masked'; id: FrameId; mask: MaskRef | null; boxes?: LayoutBoxes; name?: string }
  /** Open the viewer on the frame in the area mode (the edit toggle's right click, a long press or Shift+F10, «Правити ділянку», «Деталізувати» › «Ділянки…»); `mask` is the draft's painted area to start from, null for none; `paints` is the kind the brush starts with (none: the edit kind). The viewer answers. */
  | { kind: 'inpaint'; id: FrameId; mask: MaskRef | null; paints?: AreaKind }
  /** One more generation of each frame, with its own request and a new random seed («Згенерувати ще раз»). */
  | { kind: 'variants'; ids: readonly FrameId[] }
  /** «Деталізувати» of a picture from outside: the panel refines it with its own model and prompt field (a generated frame refines by itself, with no intent). */
  | { kind: 'detail'; id: FrameId }
  /** Open the viewer on the frame in its crop mode, the rectangle the whole picture («Обрізати…»); the viewer answers. */
  | { kind: 'crop'; id: FrameId }
  /** Open the preview on `id` with its «Коментар» field focused («Коментар…», C); the preview answers it. */
  | { kind: 'comment'; id: FrameId }
  /** Delete these frames for good («Видалити назавжди»); the gallery asks once and then does it: trashed ones in its trash view, live ones (Shift) through the trash in the same call. */
  | { kind: 'purge'; ids: readonly FrameId[] }
  /** Move these frames («Перемістити…», M); the gallery opens the dialog where frames go and does it. */
  | { kind: 'move'; ids: readonly FrameId[] }
  /** The preview was closed on `id`: the gallery makes it its cursor, selects it and brings it into view, so the next key acts on it. The studio page sends it; the gallery answers. */
  | { kind: 'show'; id: FrameId }
  /** Fetch the files the panel's model lacks and then send the frame as the panel stands («Встановити <модель> і згенерувати», the empty gallery's step); the panel answers. */
  | { kind: 'install-model' };

/** A consumer of the gallery's intents. */
export type FrameIntentListener = (intent: FrameIntent) => void;

/**
 * The UI state frames share across the studio (Pinia holds UI state only): the
 * selection (the gallery writes it, everyone may read it), the frames in display order (what a Shift
 * range and the preview's ← / → walk), the hovered tile (the tile under the pointer or with keyboard focus, `:focus-visible`; keys act on it when nothing, or only another tile, is selected), the frame
 * a vision model is reading (`describing`), the frames whose delete waits for its undo (`discarding`) and
 * the intents the gallery sends to the panel and the preview. Intents are delivered to the listeners
 * registered at that moment; one that is not listening misses it (the parameters panel is always
 * mounted beside the gallery, so nothing waits in a queue).
 */
export const useFrameStore = defineStore('frames', () => {
  const selection = shallowRef<Selection>(EMPTY_SELECTION);
  const order = shallowRef<readonly FrameId[]>([]);
  // the card of each frame in `order`, for the selection to follow a card's new main
  let cards: ReadonlyMap<FrameId, CardId> = new Map();
  const hovered = shallowRef<FrameId | null>(null);
  const describing = shallowRef<FrameId | null>(null);
  const { discarding, tiles: discardingTiles, hide, show } = useDiscarding();
  const listeners = new Set<FrameIntentListener>();

  /** The selected frames in the order they were chosen. */
  const selected = computed(() => selection.value.ids);
  const selectedSet = computed(() => new Set(selection.value.ids));

  const { selecting, startSelecting } = useFingerSelection(selection);

  const { putBack, choose } = usePutBack(selection);

  /** Applies a click (plain, Ctrl or Shift) on a frame. */
  function click(id: FrameId, modifiers: ClickModifiers): void {
    choose(clickSelection(selection.value, id, modifiers, order.value));
  }

  /** Replaces the selection with these frames. */
  function select(ids: readonly FrameId[]): void {
    choose(selectionOf(ids));
  }

  /** Replaces the selection with the frames an undo of «У кошик» brought back (`putBack`), the series' next act adding to them. */
  function selectPutBack(ids: readonly FrameId[]): void {
    choose(selectionOf(ids), ids);
  }

  /** Selects every frame of the gallery (Ctrl+A). */
  function selectAll(): void {
    choose(selectionOf(order.value));
  }

  /** Clears the selection (Esc, a click on an empty place). */
  function clear(): void {
    choose(EMPTY_SELECTION);
  }

  /**
   * Sets the frames in display order; the selection loses frames that are no longer shown, except one whose card shows another
   * frame now (`nextCards`): the new main is selected in its place, and the hovered tile is dropped with its frame (a key must not act on a frame no longer shown).
   */
  function setOrder(next: readonly FrameId[], nextCards: ReadonlyMap<FrameId, CardId> = new Map()) {
    const heirs = heirsOf(cards, nextCards);
    const shown = new Set(next);
    cards = nextCards;
    order.value = next;
    selection.value = pruneSelection(selection.value, shown, heirs);
    hovered.value = hovered.value !== null && shown.has(hovered.value) ? hovered.value : null;
  }

  function setHovered(id: FrameId | null): void {
    hovered.value = id;
  }

  /**
   * Marks the frame whose picture a vision model is reading («Промт із зображення»), or none: its
   * tile shows a pulsing badge, so the wait is visible when the parameters panel is not (a phone, a collapsed panel).
   */
  function setDescribing(id: FrameId | null): void {
    describing.value = id;
  }

  /**
   * The frames a key acts on: the selection — except that a pointer resting on (or keyboard focus on) a tile outside a selection
   * of at most one frame wins, so the tile that shows its like with the «P» hint is the one P likes. With
   * several selected the selection stays; with nothing selected the hovered tile is the target.
   */
  const targets = (): readonly FrameId[] => targetsOf(selection.value.ids, hovered.value);

  /** Sends an intent to every listener. */
  function emit(intent: FrameIntent): void {
    for (const listener of [...listeners]) {
      listener(intent);
    }
  }

  /** Listens to intents until the returned function is called (call it on unmount). */
  function onIntent(listener: FrameIntentListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    selected,
    selectedSet,
    selecting,
    startSelecting,
    order,
    hovered,
    describing,
    discarding,
    discardingTiles,
    hide,
    show,
    putBack,
    click,
    select,
    selectPutBack,
    selectAll,
    clear,
    setOrder,
    setHovered,
    setDescribing,
    targets,
    emit,
    onIntent,
  };
});
