import { LayoutBoxSchema } from '@onart/contracts';
import { watch } from 'vue';

import { quiet } from './draft-burst.ts';
import { frameRef } from './draft-logic.ts';
import { useDraftStore } from './draft-store.ts';

import type { DraftRef } from './draft-logic.ts';
import type { PanelNote } from './draft-panels.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { Draft, DraftPatch, FrameId, LayoutBox, WorkspaceId } from '@onart/contracts';
import type { Pinia } from 'pinia';

/** What of the draft the studio keeps: the fields of the panel, and the gallery frames among the references (an imported file's picture cannot come back). */
export type SavedDraft = Draft;

/** Some fields of a saved draft: what the studio holds of a workspace's draft. */
export type SavedPatch = Partial<SavedDraft>;

/**
 * The one seam the draft's persistence goes through: the studio's own store (`studioDraftSeam`), one draft per workspace. `read`
 * answers what the studio holds for the workspace, `null` where nothing was written, and rejects where the studio cannot be asked;
 * `write` keeps the draft whole and never rejects (a draft that is not kept this time is written again with the next change).
 * `leaving` is the write made as the page goes away.
 */
export interface DraftSeam {
  read: (workspaceId: WorkspaceId) => Promise<SavedPatch | null>;
  write: (workspaceId: WorkspaceId, draft: SavedDraft, leaving: boolean) => Promise<void>;
}

/** How long after the last change the draft is written (a key press is not a write). */
const WRITE_DELAY_MS = 400;

/** The fields of a patch the studio gave a value (the schema types an absent field `| undefined`, the draft's own types do not). */
const given = (patch: DraftPatch): SavedPatch =>
  Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));

/**
 * The draft kept in the studio (`draft.get | set`). Writes go one after another, so an older draft never lands over a newer one;
 * the write of a page that is going away takes `leaving`, a client whose requests outlive the page, and is queued after the write
 * in flight like the others.
 */
export function studioDraftSeam(
  client: Pick<StudioClient, 'draft'>,
  leaving: Pick<StudioClient, 'draft'> = client,
): DraftSeam {
  let queue: Promise<void> = Promise.resolve();
  const put = async (
    api: Pick<StudioClient, 'draft'>,
    workspaceId: WorkspaceId,
    draft: SavedDraft,
  ): Promise<void> => {
    try {
      await api.draft.set({ workspaceId, draft });
    } catch {
      // the studio does not answer: this draft is not kept, the next change writes it again
    }
  };
  return {
    read: async (workspaceId) => {
      const patch = await client.draft.get({ workspaceId });
      return patch === null ? null : given(patch);
    },
    write: (workspaceId, draft, goingAway) => {
      // the leaving write waits for the one in flight too, so an older write never lands after it
      queue = queue.then(() => put(goingAway ? leaving : client, workspaceId, draft));
      return queue;
    },
  };
}

/** The draft store's fields as `SavedDraft` holds them. */
function savedOf(draft: ReturnType<typeof useDraftStore>): SavedDraft {
  const frames = draft.refs.filter((ref) => ref.kind === 'frame' && ref.session !== true);
  const baseKept = frames[0]?.id === draft.refs[0]?.id;
  const base = draft.base && baseKept;
  return {
    modelId: draft.modelId,
    profileKey: draft.profileKey,
    prompt: draft.prompt,
    negative: draft.negative,
    negativeOn: draft.negativeOn,
    style: draft.style,
    idea: draft.idea,
    transparent: draft.transparent,
    loras: draft.loras.map(({ name, strength }) => ({ name, strength })),
    aspect: draft.aspect,
    size: draft.size === null ? null : { ...draft.size },
    sizeLocked: draft.sizeLocked,
    sizeRatio: draft.sizeRatio,
    sizeBase: draft.sizeBase,
    sizeLong: draft.sizeLong,
    count: draft.count,
    steps: draft.steps,
    cfg: draft.cfg,
    sampler: draft.sampler,
    scheduler: draft.scheduler,
    params: { ...draft.params },
    seed: draft.seed,
    seedFixed: draft.seedFixed,
    refs: frames.map((ref) => ref.id as FrameId), // a `frame` reference holds a frame's id
    images: savedImages(draft.images),
    // the base is the first reference: it comes back only while that one does
    base,
    startImage: draft.startImage && base,
    strength: draft.strength,
    // the pick belongs to the first reference: it comes back only while that one does
    ratioPicked: draft.ratioPicked && baseKept,
    mask: savedMask(draft, baseKept),
    // the boxes belong to the base as the area does; always written, so a stored list is replaced by an empty one
    boxes: draft.base && baseKept ? savedBoxes(draft.boxes) : [],
  };
}

/** The named pictures the studio keeps: the frames of a normal project (an imported file's picture and the session's never come back, as with the references). */
function savedImages(
  images: Readonly<Record<string, readonly DraftRef[]>>,
): Record<string, FrameId[]> {
  return Object.fromEntries(
    Object.entries(images).flatMap(([name, list]) => {
      const frames = list.filter((ref) => ref.kind === 'frame' && ref.session !== true);
      return frames.length === 0 ? [] : [[name, frames.map((ref) => ref.id as FrameId)] as const];
    }),
  );
}

/** The named pictures of a saved draft as the panel holds them. */
const restoredImages = (
  images: Readonly<Record<string, readonly FrameId[]>>,
): Record<string, DraftRef[]> =>
  Object.fromEntries(Object.entries(images).map(([name, ids]) => [name, ids.map(frameRef)]));

/**
 * The painted area the studio keeps: only a normal project's file (the session's never outlives it), and only with the base it was painted
 * on, with its count of remove areas. A mask with detail areas is not kept: the stored draft has no field for them, and restored as an area edit's alone it would drop them silently.
 */
function savedMask(draft: ReturnType<typeof useDraftStore>, baseKept: boolean): SavedDraft['mask'] {
  const { mask } = draft;
  return mask === null ||
    mask.session === true ||
    mask.detail !== undefined ||
    !draft.base ||
    !baseKept
    ? null
    : {
        id: mask.id,
        width: mask.width,
        height: mask.height,
        ...(mask.remove === undefined ? {} : { remove: mask.remove }),
      };
}

/** The boxes the studio keeps: only those its schema takes (a box just drawn has no words yet, and one refused box would refuse the whole draft). */
const savedBoxes = (boxes: readonly LayoutBox[]): LayoutBox[] =>
  boxes.filter((box) => LayoutBoxSchema.safeParse(box).success).map((box) => ({ ...box }));

/** The boxes of a saved draft as the panel holds them: with their base only; a draft stored before the boxes has none, and the panel keeps its own. */
const restoredBoxes = (boxes: SavedDraft['boxes'], withBase: boolean): { boxes?: LayoutBox[] } =>
  boxes === undefined ? {} : { boxes: withBase ? boxes.map((box) => ({ ...box })) : [] };

/** Puts the saved fields into the draft, as one programmatic write (no row of the action history). */
function restore(draft: ReturnType<typeof useDraftStore>, saved: SavedPatch): void {
  const {
    refs,
    base,
    idea,
    ratioPicked,
    mask,
    boxes,
    params,
    images,
    startImage,
    strength,
    ...values
  } = saved;
  const withRefs = refs !== undefined && refs.length > 0;
  // the area belongs to the base: it comes back only with one
  const withBase = refs === undefined ? base === true : withRefs && base === true;
  quiet(() => {
    draft.assign({
      ...values,
      // a draft stored before the model's own knobs has none: the panel keeps its own
      ...(params === undefined ? {} : { params }),
      ...(images === undefined ? {} : { images: restoredImages(images) }),
      // a draft stored before the start image has none: the panel starts without one
      startImage: withBase && startImage === true,
      strength: strength ?? null,
      ...(refs === undefined ? {} : { refs: refs.map(frameRef), base: withRefs && base === true }),
      ...(mask === undefined ? {} : { mask: withBase && mask !== null ? { ...mask } : null }),
      ...restoredBoxes(boxes, withBase),
    });
    if (idea !== undefined) {
      draft.idea = idea;
    }
    draft.ratioPicked = withRefs && ratioPicked === true;
  });
}

/** What the studio holds for `workspaceId` (`saved` null: nothing), or `null` where it cannot be asked. */
async function readHeld(
  seam: DraftSeam,
  workspaceId: WorkspaceId,
): Promise<{ saved: SavedPatch | null } | null> {
  try {
    return { saved: await seam.read(workspaceId) };
  } catch {
    return null; // the caller leaves the panel as it is
  }
}

/** The workspace the panel shows: its id, and whether it is the anonymous session (whose panel lives in memory only and is never written). */
export interface DraftPlace {
  readonly id: WorkspaceId;
  readonly session: boolean;
}

/**
 * The writes of the draft: `schedule` (after each change) writes it to the workspace it is kept for once the changes pause, never when it
 * is as the studio holds it; `flush` writes a change that still waits. `note` says what the persistence knows of the panel, for the moment
 * it is put aside.
 */
function makeWriter(seam: DraftSeam, draft: ReturnType<typeof useDraftStore>) {
  /** The workspace whose draft the panel holds; `null` where nothing is kept (it is being read, or the session shows). */
  let kept: WorkspaceId | null = null;
  /** The draft as the studio holds it, as text (`null`: unknown), so a change that puts it back writes nothing. */
  let clean: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = (leaving = false): void => {
    clearTimeout(timer);
    timer = undefined;
    if (kept !== null) {
      const saved = savedOf(draft);
      clean = JSON.stringify(saved);
      void seam.write(kept, saved, leaving);
    }
  };
  const schedule = (): void => {
    clearTimeout(timer);
    const idle = kept === null || JSON.stringify(savedOf(draft)) === clean;
    timer = idle ? undefined : setTimeout(write, WRITE_DELAY_MS);
  };
  return {
    schedule,
    /** Writes the change that waits for its pause, if any, to the workspace it was made in. */
    flush: (leaving = false): void => {
      if (timer !== undefined) {
        write(leaving);
      }
    },
    /** What is known of the panel now: held by the studio as `clean`, or not read yet (the session's panel is never read). */
    note: (): PanelNote => ({ kept: kept !== null, clean }),
    /** From now on the draft is kept for `workspaceId` (`null`: for none), where the studio holds it as the text `held`. */
    keep: (workspaceId: WorkspaceId | null, held: string | null): void => {
      kept = workspaceId;
      clean = held;
      schedule();
    },
    stop: (): void => {
      clearTimeout(timer);
    },
  };
}

/**
 * Keeps the draft of the workspace `place()` names in the studio: restores what the seam holds for it, then writes the draft after
 * each pause in its changes and when the page goes away. The panel belongs to its workspace: when the place changes, the last change
 * of the one that goes is written first and its panel is put aside as it stands (`draft.show`); the one that comes is shown as it was
 * left, with no round trip, or, never opened in this page, read from the seam (the user's own typing meanwhile is kept, and written). The
 * session's panel starts clean, is never read or written, and waits in memory while it is folded. `place()` answers `null` where
 * nothing may be kept (no workspace known yet). `draft.waiting` holds from the start until the first read is answered, so the panel does
 * not choose a start model over a draft that is still on its way. A workspace whose draft cannot be read is not written to until
 * the place changes or the page reloads, so a draft the studio holds is never replaced by a blank one; its panel is read again when it
 * is shown next. Returns the function that stops it.
 */
export function keepDraft(
  seam: DraftSeam,
  place: () => DraftPlace | null,
  pinia?: Pinia,
): () => void {
  const draft = useDraftStore(pinia);
  const writer = makeWriter(seam, draft);
  /** Counts up with each change of place: the answer of an older read is void. */
  let turn = 0;
  const snapshot = (): string => JSON.stringify(savedOf(draft));

  const load = async (workspaceId: WorkspaceId, mine: number): Promise<void> => {
    const before = snapshot();
    const answer = await readHeld(seam, workspaceId);
    if (mine !== turn) {
      return;
    }
    draft.waiting = false;
    if (answer === null) {
      // the studio cannot be asked: the panel stays as it is and is not written to, so a draft the studio holds is not overwritten
      return;
    }
    const { saved } = answer;
    const typed = snapshot() !== before;
    if (saved !== null && !typed) {
      restore(draft, saved);
    }
    // what was just restored is the studio's own: only a change on top of it is written
    writer.keep(workspaceId, typed ? null : snapshot());
  };

  /** The panel of `here` is on screen after a change of place: put the old one aside, bring this one back or start it. */
  const arrive = (here: DraftPlace, leaving: PanelNote): void => {
    const back = draft.panelId === here.id ? null : draft.show(here.id, leaving);
    draft.waiting = false;
    if (back?.kept === true) {
      // as it was left, and as the studio holds it
      writer.keep(here.id, back.clean);
    } else if (!here.session) {
      draft.waiting = true;
      void load(here.id, turn);
    }
  };

  // sync, so the last change of the draft that goes is written before anything replaces it
  const stopPlace = watch(
    () => place()?.id ?? null,
    () => {
      writer.flush();
      const leaving = writer.note();
      writer.keep(null, null);
      const here = place();
      turn += 1;
      if (here === null) {
        draft.waiting = true;
        return;
      }
      arrive(here, leaving);
    },
    { flush: 'sync', immediate: true },
  );
  const stopWatch = watch(() => savedOf(draft), writer.schedule, { deep: true });
  const onHide = (): void => {
    writer.flush(true);
  };
  window.addEventListener('pagehide', onHide);
  return () => {
    stopPlace();
    stopWatch();
    window.removeEventListener('pagehide', onHide);
    writer.stop();
    turn += 1;
    draft.waiting = false;
  };
}
