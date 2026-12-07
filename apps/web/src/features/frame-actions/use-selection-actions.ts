import { w } from '../../shared/i18n/index.ts';
import { openTarget, useFrameStore } from '../../entities/frame/index.ts';
import { useScopeAnonymous } from '../../entities/project/index.ts';
import { canCopyImage, framesWord } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { splitWhitenable, whitenWords } from './act-refusal.ts';
import { useApiActions } from './api-actions.ts';
import { copyFramePicture } from './copy-image.ts';
import { useTrashOrDiscard } from './use-discard.ts';
import { usePurgeFrames, useShiftForGood } from './use-purge.ts';
import { useOpenInProject } from './use-open-in-project.ts';
import { useCompareOriginal } from './use-original.ts';
import { useOrderHandlers } from './use-order.ts';
import { useActSupport } from './use-act-support.ts';
import { useRefine } from './use-refine.ts';
import { upscaleToOn } from './upscale-acts.ts';
import { fitsCount, requestlessAction, sessionAction, splitUpscalable } from './frame-menu.ts';

import type { WhiteFact } from '../../entities/frame/index.ts';
import type { FrameActionId } from './frame-action-id.ts';
import type { MenuPick } from '../../shared/ui/index.ts';
import type { FrameId, ModelId, Vote } from '@onart/contracts';

/** What the actions need to know that the studio does not tell them. */
interface SelectionActionsOptions {
  /** The vote a frame carries right now (a vote key turns a mixed selection on, and a selection that has it all off). */
  voteOf: (id: FrameId) => Vote | undefined;
  /** Whether the view the user looks at takes a frame off the screen once it carries this vote (null: cleared; the list asked for has a vote filter that leaves its bucket out; «Обране» never): only then the vote says «сховано» and offers «Скасувати». Default: never. */
  hidesVote?: (vote: Vote | null) => boolean;
  /** Whether a frame carries a request (`hasParams`; no for an imported picture): the actions it has no data for do nothing. Default: all do. */
  hasRequest?: (id: FrameId) => boolean;
  /** Whether a frame is in «Обране» right now (the star key turns a mixed selection on, and a selection that has it all off). */
  favoriteOf: (id: FrameId) => boolean;
  /** The picture size of a frame, where the view knows it: «Збільшити до 2048» over a selection skips the frames that are big enough. Default: unknown, so none is skipped. */
  sizeOf?: (id: FrameId) => { width: number; height: number } | undefined;
  /** What «Вибілити фон» reads of a frame (`whiteOf`): over a selection it skips the frames with nothing to whiten, and a menu stands it disabled when none can. Default: unknown, so none is skipped. */
  whiteOf?: (id: FrameId) => WhiteFact | undefined;
  /** The model that drew a frame, where the view knows it: «Той самий кадр на іншій моделі» stands disabled while no other model is installed. Default: unknown, so the row is left on. */
  modelOf?: (id: FrameId) => ModelId | null | undefined;
}

/** The frames an action is given: at least one. */
type Frames = readonly [FrameId, ...FrameId[]];

/** What the viewer hears of a «У кошик» it started: the undo of its toast, and the studio's answer (whether any frame went). */
interface TrashHooks {
  undone?: (() => void) | undefined;
  settled?: ((went: boolean) => void) | undefined;
}

/**
 * The collections' two actions, «Збільшити…», «Той самий кадр на іншій моделі» and «Залишити лише цей» are the gallery's own: it knows the point the list «До добірки…» (or the sizes of «Збільшити…», or the models) opens at and the
 * collection that is open. Here they do nothing (`cannotRun` says so before a handler is asked).
 */
const GALLERY_ONLY = {
  collect: () => undefined,
  uncollect: () => undefined,
  'upscale-to': () => undefined,
  'other-model': () => undefined,
  'keep-only': () => undefined,
} as const;

/**
 * What a key means for `action` when it cannot run on `ids`: undefined when it can, else whether the key is taken. An act that applies but cannot
 * act now (`refused`: no model of its kind, nothing to whiten) is taken and does nothing, as the gallery's own acts (`GALLERY_ONLY`) are not taken here. A page with no clipboard for pictures leaves Ctrl+C to the browser (false); an imported
 * frame (`hasRequest` says no) has no data for the actions of `requestlessAction` and does nothing, but Ctrl+Shift+C is still
 * taken (true), because in Edge it would open the DevTools element picker.
 */
function cannotRun(
  action: FrameActionId,
  ids: readonly FrameId[],
  hasRequest: SelectionActionsOptions['hasRequest'],
  refused: boolean,
): boolean | undefined {
  if (refused || action in GALLERY_ONLY) {
    return refused; // taken when refused; the gallery's own acts are not run here
  }
  if (action === 'copy-image' && !canCopyImage()) {
    return false;
  }
  const [first] = ids;
  if (
    ids.length === 1 &&
    first !== undefined &&
    hasRequest?.(first) === false &&
    requestlessAction(action) === null
  ) {
    return action === 'copy-prompt';
  }
  return undefined;
}

/** «Відкрити» as an intent: the first frame, or with exactly two the comparison, A the earlier one in the gallery's order. */
const openIntent =
  (store: ReturnType<typeof useFrameStore>) =>
  (ids: Frames): void => {
    store.emit({ kind: 'open', ...openTarget(ids, store.order) });
  };

/** An action that goes out as an intent over all the frames (the panel, or the gallery, answers it). */
const intentOf =
  (store: ReturnType<typeof useFrameStore>, kind: 'ref' | 'variants' | 'move' | 'purge') =>
  (ids: Frames): void => {
    store.emit({ kind, ids });
  };

/** The actions that go out as an intent over the first frame (the panel or the preview answers it). */
const ONE_FRAME_INTENTS = ['prompt', 'params', 'describe', 'edit', 'comment', 'crop'] as const;

/** The handlers of `ONE_FRAME_INTENTS`: each emits its intent over the first frame. */
const oneFrameIntents = (
  store: ReturnType<typeof useFrameStore>,
): Record<(typeof ONE_FRAME_INTENTS)[number], (ids: Frames) => void> =>
  Object.fromEntries(
    ONE_FRAME_INTENTS.map((kind) => [
      kind,
      ([id]: Frames): void => {
        store.emit({ kind, id });
      },
    ]),
  ) as Record<(typeof ONE_FRAME_INTENTS)[number], (ids: Frames) => void>;

/** A procedure over every given frame, one job each and one act («Вирізати фон», «Очистити кадр»). */
const procedureOn =
  (api: Pick<ReturnType<typeof useApiActions>, 'postProcessMany'>, kind: 'cutout' | 'restore') =>
  (ids: Frames): void => {
    void api.postProcessMany(ids, kind);
  };

/**
 * «Вибілити фон» over every given frame as one act: a frame with nothing to whiten (a whiten made it, or its ground is not near white) is left
 * out and one toast says how many, so a selection that has some is not refused whole.
 */
const whitenOn =
  (
    api: Pick<ReturnType<typeof useApiActions>, 'postProcessMany'>,
    whiteOf: SelectionActionsOptions['whiteOf'],
  ) =>
  (ids: Frames): void => {
    const { fit, skipped } = splitWhitenable(ids, (id) => whiteOf?.(id));
    if (skipped > 0) {
      showToast({
        text: w().web.features.frameActions.skippedFrames(
          framesWord(skipped).toLowerCase(),
          whitenWords()['not-white'].meta.toLowerCase(),
        ),
      });
    }
    if (fit.length > 0) {
      void api.postProcessMany(fit, 'whiten');
    }
  };

/**
 * «Збільшити до 2048» over every given frame as one act: a frame whose long side is 2048 or more is left out, and one toast says how
 * many, so a selection that has some is not refused whole.
 */
const upscaleOn =
  (
    api: Pick<ReturnType<typeof useApiActions>, 'postProcessMany'>,
    sizeOf: SelectionActionsOptions['sizeOf'],
  ) =>
  (ids: Frames): void => {
    const { fit, skipped } = splitUpscalable(ids, (id) => sizeOf?.(id));
    if (skipped > 0) {
      showToast({
        text: w().web.features.frameActions.skippedLongSide(
          framesWord(skipped).toLowerCase(),
          2048,
        ),
      });
    }
    if (fit.length > 0) {
      void api.postProcessMany(fit, 'upscale-2048');
    }
  };

/**
 * «Деталізувати»: a generated frame refines by itself (a cache hit opens the frame it found); a picture from outside has no model or prompt of
 * its own, so the parameters panel, which holds them, answers an intent.
 */
const detailHandler =
  (
    store: ReturnType<typeof useFrameStore>,
    refine: ReturnType<typeof useRefine>,
    hasRequest: SelectionActionsOptions['hasRequest'],
  ) =>
  ([id]: Frames): void => {
    if (hasRequest?.(id) === false) {
      store.emit({ kind: 'detail', id });
      return;
    }
    void refine(id).then((outcome) => {
      if (outcome.kind === 'existing') {
        store.emit({ kind: 'open', id: outcome.id });
      }
    });
  };

/** What each action of the menu does on the frames it is given: the table `run` calls. Call it in `setup`. */
function useActionHandlers(
  options: SelectionActionsOptions,
  api: ReturnType<typeof useApiActions>,
): Record<
  Exclude<FrameActionId, 'select-all'>,
  (ids: Frames, undone?: () => void, settled?: (went: boolean) => void) => void
> {
  const store = useFrameStore();
  const refine = useRefine();
  const openInProject = useOpenInProject();
  const compareOriginal = useCompareOriginal();
  return {
    ...GALLERY_ONLY,
    open: openIntent(store),
    'compare-original': ([id]) => void compareOriginal(id),
    'open-in-project': ([id]) => void openInProject(id),
    ref: intentOf(store, 'ref'),
    ...oneFrameIntents(store),
    // the viewer opens on the frame in the area mode, with no mask painted yet
    inpaint: ([id]) => {
      store.emit({ kind: 'inpaint', id, mask: null });
    },
    // the same mode, the brush on the detail kind («Деталізувати» › «Ділянки…»)
    'detail-areas': ([id]) => {
      store.emit({ kind: 'inpaint', id, mask: null, paints: 'detail' });
    },
    variants: intentOf(store, 'variants'),
    detail: detailHandler(store, refine, options.hasRequest),
    upscale: upscaleOn(api, options.sizeOf),
    cutout: procedureOn(api, 'cutout'),
    whiten: whitenOn(api, options.whiteOf),
    clean: procedureOn(api, 'restore'),
    duplicate: (ids) => void api.duplicateFrames(ids),
    save: (ids) => void api.save(ids),
    sheet: (ids) => void api.sheet(ids),
    reveal: ([id]) => void api.reveal(id),
    'copy-image': ([id]) => void copyFramePicture(id),
    'copy-prompt': ([id]) => void api.copyField(id, 'prompt'),
    'copy-seed': ([id]) => void api.copyField(id, 'seed'),
    like: (ids) => void api.like(ids),
    dislike: (ids) => void api.dislike(ids),
    favorite: (ids) => void api.favorite(ids),
    // the session has no trash: «Видалити» takes the frames off at once and deletes them when its toast goes
    trash: useTrashOrDiscard(api.trash),
    // restore goes at once to each frame's own project (the gallery asks which first, `usePlaceDialog`); the gallery answers move and purge
    restore: (ids) => void api.restore(ids),
    move: intentOf(store, 'move'),
    ...useOrderHandlers(),
    purge: intentOf(store, 'purge'),
  };
}

/**
 * The gallery's actions on frames, one per row of the right-click menu and per key: `run` does an
 * action on the given frames (the selection or the hovered tile) and answers whether it did anything.
 * The ones the studio API can do alone happen in `api-actions.ts` — the votes, trash with undo, reveal in the
 * folder, copy the picture, a prompt or a seed, save as PNG, 2048 and cut out; the rest are intents on the frame
 * store for the parameters panel (references, prompt, parameters, prompt from the picture, edit, more variants, and «Деталізувати» of a picture from outside) and the preview
 * (open, and «Коментар…», which opens it with the comment field focused). «Деталізувати» of a generated frame queues its own job and opens the frame only when the cache had it already.
 * Call it in `setup`.
 */
export function useSelectionActions(options: SelectionActionsOptions) {
  const store = useFrameStore();
  const api = useApiActions(options.voteOf, options.hidesVote, options.favoriteOf);
  const purge = usePurgeFrames();
  const anonymous = useScopeAnonymous();
  const shiftForGood = useShiftForGood();
  const support = useActSupport(
    (id) => options.whiteOf?.(id),
    (id) => options.modelOf?.(id),
  );

  const handlers = useActionHandlers(options, api);

  /**
   * Does `action` on `ids`. Returns false when it did nothing: no frames, an action that needs one frame given several
   * (so a key handler lets the browser keep its own meaning of the key), one that cannot run here (`cannotRun`) or that the
   * anonymous session does not have (`sessionAction`). `pick.shift` turns `trash` into `purge`: one question for frames that
   * are still live, then the trash and the purge in one call; off the PC and in the session it is the plain `trash`. `hooks.undone` hears
   * of the undo of the trash toast of this call, and of no other restore; `hooks.settled` hears, once the studio has answered a «У кошик», whether any frame went (a refused one stays, its toast says why).
   */
  function run(
    action: FrameActionId,
    ids: readonly FrameId[],
    pick?: MenuPick,
    hooks: TrashHooks = {},
  ): boolean {
    if (pick?.shift === true && action === 'trash' && shiftForGood.value) {
      return run('purge', ids);
    }
    if (action === 'select-all') {
      store.selectAll();
      return true;
    }
    if (anonymous.value && sessionAction(action) === null) {
      return false;
    }
    const [first, ...rest] = ids;
    if (first === undefined || !fitsCount(action, ids.length)) {
      return false;
    }
    // an act that applies but cannot act now (no model of its kind, nothing to whiten): its row says why; the key is taken and says nothing
    const refused = support.refusalOf(action, ids) !== undefined;
    const declined = cannotRun(action, ids, options.hasRequest, refused);
    if (declined !== undefined) {
      return declined;
    }
    handlers[action]([first, ...rest], hooks.undone, hooks.settled);
    return true;
  }

  return {
    run,
    /** The acts over `ids` that apply but cannot act now, for a menu's rows (`useActSupport`). */
    refusalsOf: support.refusalsOf,
    /** The refusal of `action` over `ids`, if it has one: the viewer's keys and rows read it. */
    refusalOf: support.refusalOf,
    purge,
    restore: api.restore,
    /** «Збільшити…» after its menu chose `size`: the frames it can run on are queued as one act. */
    upscaleTo: upscaleToOn(api, (id) => options.sizeOf?.(id)),
    /** «Той самий кадр на іншій моделі» after its menu chose `model`: the parameters panel sends the frame's request on it. */
    onModel: (id: FrameId, model: ModelId): void => {
      store.emit({ kind: 'on-model', id, model });
    },
  };
}

/** What `useSelectionActions` answers: the acts the gallery and the viewer run on frames. */
export type SelectionActions = ReturnType<typeof useSelectionActions>;
