import { computed, ref } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { useFromElsewhere, useScopeAnonymous } from '../../entities/project/index.ts';
import { useDraftStore, useIntakeDoors } from '../../features/compose/index.ts';
import {
  canUpscaleFrame,
  catalogKindOf,
  frameMenuEntries,
  imageRowName,
  isFrameAction,
  trashMenuEntries,
  useDetailSupport,
  useFrameHold,
  useInpaintSupport,
  useOriginalOf,
} from '../../features/frame-actions/index.ts';
import { useOpenHelperCatalog } from '../../features/settings-nav/index.ts';
import { canCopyImage, canCopyText } from '../../shared/lib/index.ts';
import { canOrderAny } from './reorder.ts';
import { requestMates } from './request-mates.ts';

import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';
import type {
  ActRefusals,
  FrameActionId,
  useCollectionView,
} from '../../features/frame-actions/index.ts';
import type { MenuPick } from '../../shared/ui/index.ts';
import type { FrameEntry, GallerySection } from './sections.ts';
import type { CollectAt } from './use-gallery-acts.ts';

/** What `useGalleryMenus` needs from the gallery. */
export interface GalleryMenusDeps {
  sections: Readonly<Ref<readonly GallerySection[]>>;
  framesById: Readonly<Ref<ReadonlyMap<FrameId, FrameEntry>>>;
  collect: ReturnType<typeof useCollectionView>;
  /** The trash view is open: its menu puts back and deletes for good. */
  trash: Readonly<Ref<boolean>>;
  /** The frames of this view have an order of their own. */
  canOrder: Readonly<Ref<boolean>>;
  /** This device may delete for good. */
  canPurge: Readonly<Ref<boolean>>;
  /** Does `action` on `ids`. */
  run: (action: FrameActionId, ids: readonly FrameId[], pick?: MenuPick) => boolean;
  /** The acts over `ids` that apply but cannot act now (`useActSupport`): their rows stand disabled with the reason. */
  refusalsOf: (ids: readonly FrameId[]) => ActRefusals;
  collectAt: CollectAt;
  /** The window is a phone's: the menu is a sheet. */
  phone: Readonly<Ref<boolean>>;
  /** No pointer hovers: a menu lights no row, whoever asked. */
  touch: Readonly<Ref<boolean>>;
  /** A tile asked for the menu: the cursor goes to it. */
  cursorTo: (key: string) => void;
}

/** A point of the screen. */
interface Point {
  x: number;
  y: number;
}

/** What the selected frames say about the rows: all of them voted, how many carry a request, whether some frame can be enlarged. */
function useSelectionFacts(
  framesById: GalleryMenusDeps['framesById'],
  sections: GalleryMenusDeps['sections'],
) {
  const store = useFrameStore();
  const draft = useDraftStore();
  const every = (is: (frame: FrameEntry | undefined) => boolean) =>
    computed(() => store.selected.every((id) => is(framesById.value.get(id))));
  // a picture from outside is refined with the panel's model, so the row shows where that model can
  const canDetail = useDetailSupport(
    () => store.selected,
    () => draft.modelId,
    () => draft.prompt,
  );
  // «Правити ділянку» runs on the panel's model: the row shows where that model has a mode for it
  const canInpaint = useInpaintSupport(() => draft.modelId);
  // «Порівняти з оригіналом»: the one selected frame repeats another that is still there
  const original = useOriginalOf(() => store.selected);
  // a job reads a selected frame, or the gallery moves: the acts that would meet the studio's refusal are left out
  const held = useFrameHold(() => store.selected);
  // the parameters panel knows first what it would refuse: a stack with no room, a model with no references, a busy assistant
  const doors = useIntakeDoors(() => store.selected);
  // how many selected frames carry a request (an imported picture and a 2048 or cut-out child have none): the rows that need one
  // («Застосувати параметри», «Згенерувати ще раз», the prompt and seed ones) follow it
  const withRequest = computed(
    () => store.selected.filter((id) => framesById.value.get(id)?.hasParams !== false).length,
  );
  return {
    allLiked: every((frame) => frame?.vote === 'like'),
    allDisliked: every((frame) => frame?.vote === 'dislike'),
    allFavorite: every((frame) => frame?.favorite === true),
    canDetail,
    canInpaint,
    canCompareOriginal: computed(() => original.value !== null),
    held,
    canRef: computed(() => doors.refs.value === null),
    imageInputs: doors.images,
    canDescribe: computed(() => !doors.helperBusy.value),
    canParams: doors.paramsReady,
    withRequest,
    canRerun: computed(() => withRequest.value > 0),
    // «Залишити лише цей» is for a frame whose request made others that are on screen
    canKeepOnly: computed(() => {
      const [id] = store.selected;
      return (
        store.selected.length === 1 &&
        id !== undefined &&
        requestMates(sections.value, [id]).length > 0
      );
    }),
    // «Збільшити до 2048» of frames all already that big has nothing to do
    canUpscale: computed(() =>
      store.selected.some((id) => {
        const frame = framesById.value.get(id);
        return frame === undefined || canUpscaleFrame(frame);
      }),
    ),
  };
}

/** The rows of the menu for the frames selected: the trash view's, or the usual one. */
function useMenuEntries(
  { sections, collect, trash, canOrder, canPurge, phone, refusalsOf }: GalleryMenusDeps,
  facts: ReturnType<typeof useSelectionFacts>,
) {
  const store = useFrameStore();
  const anonymous = useScopeAnonymous();
  // «Обране» and a collection gather frames of several projects: «Відкрити в колекції» is drawn there
  const fromElsewhere = useFromElsewhere();
  const copyable = canCopyImage();
  const copyableText = canCopyText();
  return computed(() =>
    trash.value
      ? trashMenuEntries(store.selected.length, {
          sheet: phone.value,
          canPurge: canPurge.value,
          anonymous: anonymous.value,
          canCopyImage: copyable,
          canCopyText: copyableText,
          held: facts.held.value,
          canParams: facts.canParams.value,
          withRequest: facts.withRequest.value,
        })
      : frameMenuEntries(store.selected.length, {
          allLiked: facts.allLiked.value,
          allDisliked: facts.allDisliked.value,
          allFavorite: facts.allFavorite.value,
          inCollection: collect.id.value !== null,
          sheet: phone.value,
          canDetail: facts.canDetail.value,
          canInpaint: facts.canInpaint.value,
          canCompareOriginal: facts.canCompareOriginal.value,
          withRequest: facts.withRequest.value,
          canCopyImage: copyable,
          canCopyText: copyableText,
          held: facts.held.value,
          canRef: facts.canRef.value,
          imageInputs: facts.imageInputs.value,
          canDescribe: facts.canDescribe.value,
          canParams: facts.canParams.value,
          canUpscale: facts.canUpscale.value,
          refused: refusalsOf(store.selected),
          canOrder: canOrder.value && canOrderAny(sections.value, store.selectedSet),
          canKeepOnly: facts.canKeepOnly.value,
          anonymous: anonymous.value,
          canPurge: canPurge.value,
          elsewhere: fromElsewhere.value,
        }),
  );
}

/**
 * The right-click menu of the gallery and the selection bar's «⋯»: its rows follow the frames selected, and a pick runs on them.
 * Call it in `setup`.
 */
export function useGalleryMenus(deps: GalleryMenusDeps) {
  const { run, collectAt, touch, cursorTo } = deps;
  const store = useFrameStore();
  const facts = useSelectionFacts(deps.framesById, deps.sections);
  const entries = useMenuEntries(deps, facts);
  const openCatalog = useOpenHelperCatalog();
  const open = ref(false);
  const point = ref<Point>({ x: 0, y: 0 });
  // the menu came from a finger (a long press): no row takes focus, so none reads as already chosen (the sheet on a phone)
  const byTouch = ref(false);

  function ask(at: Point, touched: boolean): void {
    point.value = at;
    byTouch.value = touched || touch.value;
    open.value = true;
  }

  // `touched` comes from the tile or the pending tile: a finger or pen asked, so the menu lights no row; a screen with no
  // hover lights none either, whoever asked
  // While a finger builds a selection the tile's «⋯» adds its frame and asks for the menu of the whole selection (it never
  // replaces it); a finger's menu on a lone frame makes it the first of a selection, so the bar and the ring agree.
  function onMenu(entry: FrameEntry, at: Point, touched: boolean): void {
    if (!store.selectedSet.has(entry.id)) {
      if (touched && store.selecting) {
        store.click(entry.id, { toggle: true, range: false });
      } else {
        store.select([entry.id]);
      }
    }
    if (touched) {
      store.startSelecting();
    }
    cursorTo(entry.key);
    ask(at, touched);
  }

  /** The selection bar's «⋯»: the same menu, on the selection as it stands. */
  function onBarMenu(at: Point): void {
    ask(at, true);
  }

  /** The selection bar's «До добірки…»: the list opens at the button. */
  function onBarCollect(at: Point): void {
    collectAt.point = at;
    collectAt.byTouch = touch.value;
    run('collect', store.selected);
  }

  function onMenuAction(value: string, pick: MenuPick): void {
    const input = imageRowName(value);
    const catalog = catalogKindOf(value);
    if (catalog !== null) {
      // a disabled act's way out: «Знайти в каталозі» at the kind its model is missing
      void openCatalog(catalog);
    } else if (input !== null) {
      // «Як контроль»: the selected frames go to the named input of the panel's model, which the panel answers
      store.emit({ kind: 'image', name: input, ids: [...store.selected] });
    } else if (isFrameAction(value)) {
      collectAt.point = point.value;
      collectAt.byTouch = byTouch.value;
      run(value, store.selected, pick);
    }
  }

  return {
    open,
    point,
    byTouch,
    entries,
    allLiked: facts.allLiked,
    allDisliked: facts.allDisliked,
    allFavorite: facts.allFavorite,
    canRerun: facts.canRerun,
    canRef: facts.canRef,
    held: facts.held,
    onMenu,
    onBarMenu,
    onBarCollect,
    onMenuAction,
  };
}
