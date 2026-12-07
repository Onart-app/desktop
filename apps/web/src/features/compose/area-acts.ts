import { useFrameStore } from '../../entities/frame/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { draftFlips } from './draft-burst.ts';
import { useDraftStore } from './draft-store.ts';
import { snapshotParams } from './frame-params.ts';
import { refChipLabel } from './mode.ts';
import { announceRemoved } from './removal.ts';
import { w } from '../../shared/i18n/index.ts';

import type { FrameId } from '@onart/contracts';
import type { DropTarget } from '../../shared/ui/index.ts';
import type { MaskRef } from '../../entities/frame/index.ts';

/**
 * Puts the painted area back after the undo of a removal of its base `id`: only while that picture is the base again, and only where no
 * other area stands (the base's own restore ran first).
 */
export function restoreArea(
  draft: ReturnType<typeof useDraftStore>,
  id: string,
  mask: MaskRef | null,
): void {
  if (draft.base && draft.refs[0]?.id === id && draft.mask === null) {
    draft.mask = mask;
  }
}

/** What a move that changes the base touches: the references, edit mode, whether the base counted as applied and the painted area. */
const MOVE_KEYS = ['refs', 'base', 'baseApplied', 'startImage', 'mask'] as const;

type DraftStore = ReturnType<typeof useDraftStore>;

/**
 * Runs `change`, a move that changes the base, and announces it with one toast that swaps the whole move back and forth (the references, edit
 * mode, whether the base counted as applied and the area). A move to the base (`toBase`) always says so; one that leaves it says only that an area went.
 */
function changeBase(draft: DraftStore, change: () => void, toBase: boolean): void {
  const before = snapshotParams(draft, MOVE_KEYS);
  const lost = draft.mask;
  change();
  draft.baseApplied = false;
  if (lost === null && !toBase) {
    return;
  }
  showToast({
    text:
      lost === null
        ? w().web.features.compose.frameTo(refChipLabel(0, true))
        : w().web.features.compose.removed(w().common.area),
    mark: lost === null ? ('base' as const) : ('area' as const),
    ...draftFlips(draft, MOVE_KEYS, before),
  });
}

/**
 * A circle of the references row was let go over `to` (`c-ref-circles` `move`). Over the base it becomes the base and edit mode comes on, the old base
 * (if any) being the first reference after it; the base let go among the references leaves edit mode and lands at its place; a reference let go
 * among the references changes only its place, never the base. The painted area belongs to the base: it goes with any change of it, and one toast
 * («Прибрано: Ділянка» when an area went, «Кадр → База» otherwise, «Скасувати») puts the base, the place, edit mode and the area back.
 */
function moveCircleIn(draft: DraftStore, key: string, to: DropTarget): void {
  const from = draft.refs.findIndex((entry) => entry.id === key);
  if (from < 0) {
    return;
  }
  const isBase = draft.base && from === 0;
  if (to.stack === 'refs' && !isBase) {
    draft.moveRef(from, to.at + (draft.base ? 1 : 0));
  } else if (to.stack === 'base' && !isBase) {
    changeBase(
      draft,
      () => {
        draft.moveRef(from, 0);
        draft.base = true;
      },
      true,
    );
  } else if (to.stack === 'refs') {
    changeBase(
      draft,
      () => {
        draft.base = false;
        draft.startImage = false;
        draft.moveRef(0, to.at);
      },
      false,
    );
  }
}

/**
 * What the panel does with the painted area of its base («Правити ділянку»), beyond taking it from the viewer (`maskFrame`, in the intake):
 * the edit toggle's press, which takes the area off with the base; «Прибрати ділянку», which takes only the area; a circle let go over the
 * base or among the references (`moveCircle`); and the ask to the viewer to paint it. Each removal says «Прибрано: Ділянка» with «Скасувати». Call it in `setup`.
 */
export function useAreaActs() {
  const draft = useDraftStore();
  const frames = useFrameStore();

  /** The edit toggle's press: edit mode flips; a base's painted area goes with it. */
  function toggleEdit(): void {
    const { mask } = draft;
    const id = draft.refs[0]?.id;
    draft.base = !draft.base;
    draft.baseApplied = false;
    draft.startImage &&= draft.base;
    if (mask === null || draft.base || id === undefined) {
      return;
    }
    draft.mask = null;
    announceRemoved(
      w().common.area,
      () => {
        // only while that picture is still first: another base never takes this area
        if (draft.refs[0]?.id === id) {
          draft.base = true;
          restoreArea(draft, id, mask);
        }
      },
      () => {
        draft.mask = null;
        draft.base = false;
      },
    );
  }

  /**
   * The base circle's «Стартове зображення» row: the base becomes the start image of an image-to-image frame, or goes back to being
   * the picture the model edits (the row says which). Only a base the model both edits and starts a frame from is offered it.
   */
  function toggleStartImage(): void {
    draft.startImage = !draft.startImage;
  }

  /** «Прибрати ділянку»: the base stays, its painted area goes. */
  function removeMask(): void {
    const { mask } = draft;
    const id = draft.refs[0]?.id;
    if (mask === null || id === undefined) {
      return;
    }
    draft.mask = null;
    announceRemoved(
      w().common.area,
      () => {
        restoreArea(draft, id, mask);
      },
      () => {
        draft.mask = null;
      },
    );
  }

  /** A circle of the references row was let go over `to` (`c-ref-circles` `move`); see `moveCircleIn`. */
  function moveCircle(key: string, to: DropTarget): void {
    moveCircleIn(draft, key, to);
  }

  /**
   * Asks the viewer to open the base in the area mode, starting from the draft's painted area (the edit toggle's right click, long press and
   * Shift+F10). It does nothing without an active base that is a frame of the gallery.
   */
  function openBaseArea(): void {
    const first = draft.refs[0];
    if (draft.base && first?.kind === 'frame') {
      frames.emit({ kind: 'inpaint', id: first.id as FrameId, mask: draft.mask });
    }
  }

  return { toggleEdit, toggleStartImage, removeMask, moveCircle, openBaseArea };
}
