import { computed, nextTick, onBeforeUnmount, onMounted } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { useProjectScope, useTrashedFrames } from '../../entities/project/index.ts';
import {
  isOrderAction,
  usePurgeConfirm,
  useSelectionActions,
  usePurgeAllowed,
  useShiftForGood,
  useMenuAsk,
  useVersionsWith,
} from '../../features/frame-actions/index.ts';
import { atEdge, edgeCalls } from './reorder.ts';
import { requestMates } from './request-mates.ts';
import { useRelocation } from './use-relocation.ts';

import type {
  FrameActionId,
  SelectionActions,
  useCollectionView,
  useOrderFrames,
} from '../../features/frame-actions/index.ts';
import type { MenuPick } from '../../shared/ui/index.ts';
import type { useGalleryData } from './gallery-data.ts';
import type { FrameEntry, GallerySection } from './sections.ts';
import type { FrameId, FramesPurgeInput } from '@onart/contracts';
import type { Ref } from 'vue';

/** What `useGalleryActs` needs from the gallery. */
export interface GalleryActsDeps {
  /** What the gallery draws now. */
  sections: Readonly<Ref<readonly GallerySection[]>>;
  data: ReturnType<typeof useGalleryData>;
  /** A collection's view and the list «До добірки…». */
  collect: ReturnType<typeof useCollectionView>;
  /** A single project's view: not «Обране», the trash or a collection. */
  projectView: Readonly<Ref<boolean>>;
  /** Sends the user's order (`useOrderFrames`); the reorder drag uses the same. */
  orderFrames: ReturnType<typeof useOrderFrames>;
  /** Frames were deleted: the cursor moves on to the frame that takes their place. */
  onDeleted: (ids: readonly FrameId[]) => void;
}

/** Where «До добірки…» opens its list: the menu's point, or the selection bar's button (set by whoever asks; a menu closes first, so the list opens a tick later). */
export interface CollectAt {
  point: { x: number; y: number };
  byTouch: boolean;
}

/** The finished frames on screen by id: their vote, whether the picture was imported, and its size. */
function useFramesById(sections: Readonly<Ref<readonly GallerySection[]>>) {
  return computed(() => {
    const map = new Map<FrameId, FrameEntry>();
    for (const section of sections.value) {
      for (const entry of section.entries) {
        if (entry.kind === 'frame') {
          map.set(entry.id, entry);
        }
      }
    }
    return map;
  });
}

/**
 * «На початок» / «У кінець»: the frames of a project go before the first or after the last frame. A grouped gallery makes one call per
 * group that holds a selected frame, one toast for all; the plain gallery's single call is `useSelectionActions`'. The answer is
 * what the act did, or undefined when the plain call goes on.
 */
function useOrderActs({ sections, data, projectView, orderFrames }: GalleryActsDeps) {
  /** False when no group needed a call (upload frames, a block at its end already). */
  function inGroups(action: 'to-start' | 'to-end', ids: readonly FrameId[]): boolean {
    const edge = action === 'to-start' ? 'first' : 'last';
    const steps = edgeCalls(sections.value, new Set(ids), edge);
    if (steps.length > 0) {
      void orderFrames(steps);
    }
    return steps.length > 0;
  }

  /** The plain gallery's frames are at that end already, so a call would say «Порядок змінено» about nothing; below the loaded pages «У кінець» still has frames to pass. */
  function changesNothing(action: 'to-start' | 'to-end', ids: readonly FrameId[]): boolean {
    const edge = action === 'to-start' ? 'first' : 'last';
    return atEdge(sections.value, new Set(ids), edge) && (edge === 'first' || !data.hasNext.value);
  }

  return (action: FrameActionId, ids: readonly FrameId[]): boolean | undefined => {
    if (!isOrderAction(action)) {
      return undefined;
    }
    if (!projectView.value) {
      return false;
    }
    if (data.grouped.value) {
      return inGroups(action, ids);
    }
    return changesNothing(action, ids) ? false : undefined;
  };
}

/**
 * The trash view: put back, or delete for good after one question (the PC alone). The question is asked once for frames and once
 * for «Очистити кошик», which names the frames the «Кошик» row counts.
 */
function useTrashQuestions({ data, onDeleted }: GalleryActsDeps, purge: SelectionActions['purge']) {
  const store = useFrameStore();
  const scope = useProjectScope();
  const trashed = useTrashedFrames(() => scope.workspaceId?.value ?? null);
  const canPurge = usePurgeAllowed();
  const versionsWith = useVersionsWith();
  const confirmPurge = usePurgeConfirm((input: FramesPurgeInput, options) => {
    if ('ids' in input) {
      onDeleted(input.ids);
    }
    return purge(input, options);
  });
  // «Очистити кошик» is drawn while the trash has frames and this device may delete them for good
  const emptiable = computed(
    () => data.trash.value && canPurge.value && (trashed.value?.ids.length ?? 0) > 0,
  );

  /** «Очистити кошик»: asks once about the trashed frames the «Кошик» row counts. */
  function askEmptyTrash(): void {
    const workspaceId = scope.workspaceId?.value ?? null;
    // the counted trash is this workspace's, so «all» names it: another workspace's trash stays
    if (trashed.value !== null && workspaceId !== null) {
      confirmPurge.askAll(
        workspaceId,
        trashed.value.ids,
        trashed.value.more,
        versionsWith(trashed.value.ids),
      );
    }
  }

  let stopIntents: (() => void) | undefined;
  onMounted(() => {
    // «Видалити назавжди» from the menu, the tile, the bar or Del arrives as an intent: this widget owns the question
    stopIntents = store.onIntent((intent) => {
      if (intent.kind === 'purge') {
        // in the trash view the frames are trashed already; anywhere else they are live and the call trashes them first (Shift)
        confirmPurge.ask(
          intent.ids,
          versionsWith(intent.ids),
          data.trash.value ? {} : { active: true },
        );
      }
    });
  });
  onBeforeUnmount(() => {
    stopIntents?.();
  });

  return {
    trashed,
    canPurge,
    emptiable,
    askEmptyTrash,
    purgeOpen: confirmPurge.open,
    purgeTitle: confirmPurge.title,
    deleteForGood: (): void => {
      void confirmPurge.confirm();
    },
  };
}

/** A move through the menu, the bar or the key M opens the dialog where frames go (`relocation`). Call it in `setup`. */
function useMoveIntent(
  store: ReturnType<typeof useFrameStore>,
  relocation: ReturnType<typeof useRelocation>,
): void {
  let stop: (() => void) | undefined;
  onMounted(() => {
    stop = store.onIntent((intent) => {
      if (intent.kind === 'move') {
        relocation.openMove(intent.ids);
      }
    });
  });
  onBeforeUnmount(() => {
    stop?.();
  });
}

/** What `useSelectionActions` reads of the frames on screen: their marks, whether they carry a request, their size, white fact and model. */
function frameFacts(
  framesById: ReturnType<typeof useFramesById>,
  hidesVote: GalleryActsDeps['data']['hidesVote'],
) {
  return {
    voteOf: (id: FrameId) => framesById.value.get(id)?.vote,
    hidesVote,
    favoriteOf: (id: FrameId) => framesById.value.get(id)?.favorite === true,
    hasRequest: (id: FrameId) => framesById.value.get(id)?.hasParams !== false,
    sizeOf: (id: FrameId) => framesById.value.get(id),
    whiteOf: (id: FrameId) => framesById.value.get(id)?.white,
    modelOf: (id: FrameId) => framesById.value.get(id)?.model,
  };
}

/**
 * What the gallery does with frames: every act of `useSelectionActions`, except «Відновити» (it asks for the project first),
 * «До добірки…» and the order of a grouped gallery, plus the questions only this view asks — delete for good after one confirmation,
 * «Очистити кошик» — and the dialog where frames go (between projects and workspaces: «Перемістити…» and «Відновити» open it). Call it in `setup`.
 */
export function useGalleryActs(deps: GalleryActsDeps) {
  const { sections, collect, projectView, onDeleted } = deps;
  const store = useFrameStore();
  const scope = useProjectScope();
  const framesById = useFramesById(sections);
  const frameActions = useSelectionActions(frameFacts(framesById, deps.data.hidesVote));
  const relocation = useRelocation({
    restore: frameActions.restore,
    // a frame of the grouped gallery has no project of its own: it is in the page's
    projectOf: (id) => framesById.value.get(id)?.projectId ?? scope.projectId.value ?? undefined,
    deletedOf: (id) => framesById.value.get(id)?.trashSource !== undefined,
    revivableOf: (id) => framesById.value.get(id)?.revivable,
    moved: () => {
      store.clear();
    },
  });
  const orderAct = useOrderActs(deps);
  const trash = useTrashQuestions(deps, frameActions.purge);
  const shiftForGood = useShiftForGood();
  const collectAt: CollectAt = { point: { x: 0, y: 0 }, byTouch: false };
  // the rows with a second menu («Збільшити…», «Той самий кадр на іншій моделі»): it opens where the first was, a tick after it has closed
  const upscaleAsk = useMenuAsk();
  const otherModelAsk = useMenuAsk();
  const seconds = { 'upscale-to': upscaleAsk, 'other-model': otherModelAsk } as const;

  /** The acts that need the view: the project a restore goes to, the list of collections, and «Залишити лише цей» (the request's other frames go to the trash under one undo; false when it has none). */
  function viewAct(action: FrameActionId, ids: readonly FrameId[]): boolean | undefined {
    if (ids.length === 0) {
      return undefined;
    }
    if (action === 'restore') {
      relocation.askRestore(ids);
    } else if (action === 'collect') {
      void nextTick().then(() => {
        collect.ask(ids, collectAt.point, collectAt.byTouch);
      });
    } else if (action === 'upscale-to' || action === 'other-model') {
      void nextTick().then(() => {
        seconds[action].ask(ids, collectAt.point, collectAt.byTouch);
      });
    } else if (action === 'uncollect' && collect.id.value !== null) {
      collect.uncollect(ids);
    } else if (action === 'keep-only') {
      const others = requestMates(sections.value, ids);
      return others.length > 0 && frameActions.run('trash', others);
    } else {
      return undefined;
    }
    return true;
  }

  /** Whether `run` of `action` with `pick` deletes now (a Shift press asks first, and nothing is gone before the answer). */
  const deletesNow = (action: FrameActionId, pick: MenuPick | undefined): boolean =>
    action === 'trash' && !(pick?.shift === true && shiftForGood.value);

  /** Does `action` on `ids`; false when it did nothing. */
  function run(action: FrameActionId, ids: readonly FrameId[], pick?: MenuPick): boolean {
    // an act that applies but cannot act now: its row says why, and a key says nothing
    const refused = frameActions.refusalOf(action, ids) !== undefined;
    const own = refused || (viewAct(action, ids) ?? orderAct(action, ids));
    if (own !== undefined) {
      return own;
    }
    const done = frameActions.run(action, ids, pick);
    if (done && deletesNow(action, pick)) {
      onDeleted(ids);
    }
    return done;
  }

  useMoveIntent(store, relocation);

  return {
    framesById,
    relocation,
    canOrder: projectView,
    run,
    collectAt,
    upscaleAsk,
    upscaleTo: frameActions.upscaleTo,
    otherModelAsk,
    onModel: frameActions.onModel,
    refusalsOf: frameActions.refusalsOf,
    shiftForGood,
    ...trash,
  };
}
