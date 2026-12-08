import { maskModeOf } from '@onart/contracts';

import { useProjectScope, useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import {
  importRefusalReason,
  missText,
  prefilter,
  refinedMiss,
  swapFlips,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { restoreArea } from './area-acts.ts';
import { frameRef, markSession, markSessionMask, uploadedRef } from './draft-logic.ts';
import { draftFlips, quiet } from './draft-burst.ts';
import { discardUnheld } from './ref-urls.ts';
import { useDraftStore } from './draft-store.ts';
import { useApplyParams } from './apply-params.ts';
import { errorToast } from './error-text.ts';
import {
  alreadyInRefs,
  baseOn,
  holdsOnlyBase,
  modelTakesNoRefs,
  refChipLabel,
  refLimit,
  refsFull,
  takesReferences,
} from './mode.ts';
import { announceRemoved } from './removal.ts';
import { snapshotParams } from './frame-params.ts';
import { noParamsText, requestSourceFrameOf } from './frame-request.ts';
import { w } from '../../shared/i18n/index.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MaskRef } from '../../entities/frame/index.ts';
import type { Composer } from './composer.ts';
import type { DraftRef } from './draft-logic.ts';
import type { ImportMiss, MissedFile } from '../../shared/lib/index.ts';
import type { FrameId, GeneratedFrame, LayoutBoxes, ProjectId } from '@onart/contracts';

/**
 * A model that takes no references would ignore what was added: the add is refused with the zone's words, completed to a sentence. A
 * painted area (`masked`) is taken by a model with a mode for it, whose init image the picture becomes.
 */
function refused(composer: Composer, masked = false): boolean {
  const info = composer.info.value;
  if (
    info === undefined ||
    takesReferences(info) ||
    (masked && maskModeOf(info.modes) !== undefined)
  ) {
    return false;
  }
  showToast({ text: modelTakesNoRefs() });
  return true;
}

/**
 * A drop that would add a picture the references' stack has no room for is refused with the zone's words (a model that takes no more): the
 * picked mode holds all it takes, and none of `ids` is among the references already (a duplicate adds nothing and says where it is). A move
 * inside the row never comes here, so it never drops a circle.
 */
function stackFull(
  composer: Composer,
  draft: ReturnType<typeof useDraftStore>,
  ids: readonly string[],
): boolean {
  const limit = refLimit(composer.mode.value);
  const adds = ids.some((id) => !draft.refs.some((entry) => entry.id === id));
  if (limit === null || !adds || draft.refs.length < limit || replacesBase(composer, draft)) {
    return false;
  }
  showToast({ text: refsFull() });
  return true;
}

/**
 * Whether a picture added now takes the place of the one in the zone: the model's only use of a picture is to start from it
 * (`holdsOnlyBase`) and one is held. The zone never refuses a picture then.
 */
function replacesBase(composer: Composer, draft: ReturnType<typeof useDraftStore>): boolean {
  const info = composer.info.value;
  return info !== undefined && holdsOnlyBase(info) && draft.refs.length > 0;
}

/** What replacing the base touches: the references, the base's marks and its painted area. */
const REPLACE_KEYS = ['refs', 'base', 'baseApplied', 'startImage', 'mask'] as const;

/**
 * `item` takes the place of the picture in the zone at once, and one toast says so: «Скасувати» puts the old picture and what went with it
 * back (`draftFlips`). The picture that is there already only says so.
 */
function replaceBase(draft: ReturnType<typeof useDraftStore>, item: DraftRef): void {
  if (draft.refs.some((entry) => entry.id === item.id)) {
    announceAdd(draft, [], 0, true);
    return;
  }
  const before = snapshotParams(draft, REPLACE_KEYS);
  draft.removeRefs(draft.refs.map((entry) => entry.id));
  draft.addRefs([item]);
  showToast({
    text: w().web.features.compose.frameTo(refChipLabel(0, true)),
    mark: 'base' as const,
    ...draftFlips(draft, REPLACE_KEYS, before),
  });
}

/** The ids stand for files not uploaded yet: each one is a new picture. */
const NEW_FILE = ['file'];

/**
 * Tells what an add did with a toast: that the frame was added (with «Скасувати»), or
 * the one a duplicate already sat at.
 */
function announceAdd(
  draft: ReturnType<typeof useDraftStore>,
  added: readonly DraftRef[],
  existing: number | null,
  based: boolean,
): void {
  if (added.length === 0) {
    showToast({
      text:
        existing === null
          ? w().web.features.compose.refs.nothingAdded
          : alreadyInRefs(refChipLabel(existing, based)),
    });
    return;
  }
  const many = w().web.features.compose.refs.added(added.length);
  showToast({
    text: added.length === 1 ? w().common.addedToRefs : many,
    mark: 'refs',
    undo: () => {
      draft.removeRefs(added.map((entry) => entry.id));
    },
    redo: () => {
      draft.addRefs(added);
    },
  });
}

/**
 * A press on a reference circle (or its ✕): it leaves the references and a toast offers «Скасувати», which puts it back at its
 * place with edit mode as it was.
 */
function removeRef(draft: ReturnType<typeof useDraftStore>, id: string, based: boolean): void {
  const index = draft.refs.findIndex((entry) => entry.id === id);
  const item = draft.refs[index];
  if (item === undefined) {
    return;
  }
  const { base, baseApplied, mask } = draft;
  const label = refChipLabel(index, based);
  draft.removeRefs([id]);
  announceRemoved(
    label,
    () => {
      draft.restoreRef(item, index, base, baseApplied);
      restoreArea(draft, id, mask);
    },
    () => {
      draft.removeRefs([id]);
    },
  );
}

/** The files a file input's dialog picked, taken out of the input so the same file can be picked again. */
export function pickedFiles(event: Event): File[] {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = '';
  return files;
}

/**
 * Uploads image files from the disk through `assets.upload`: the bytes go to the server, which keeps them in the project's `.onart/refs`
 * (a page never knows a file's path). A file of another type or over 200 MiB is not sent; every miss is one toast in the words of
 * the gallery's import. Gives the references made, in the order of the files (empty when none, or no project).
 */
export async function uploadFiles(
  client: StudioClient,
  projectId: ProjectId | null,
  files: readonly File[],
): Promise<DraftRef[]> {
  if (projectId === null) {
    showToast({ text: w().web.shared.lib.engineWords.noProject });
    return [];
  }
  const { send, refused } = prefilter(files);
  const misses: MissedFile[] = [...refused];
  const items: DraftRef[] = [];
  for (const file of send) {
    try {
      const asset = await client.assets.upload({ projectId, file });
      items.push(uploadedRef(asset, file));
    } catch (error) {
      const reason: ImportMiss = importRefusalReason(error) ?? 'failed';
      misses.push({ name: file.name, reason: await refinedMiss(file, reason) });
    }
  }
  if (misses.length > 0) {
    showToast({ text: missText(misses) });
  }
  return items;
}

/** What making a picture the base changes: the references, edit mode, whether the base counted as applied, its painted area and boxes, the style chip and the prompt the instruction replaces. */
const BASE_KEYS = ['refs', 'base', 'baseApplied', 'mask', 'boxes', 'style', 'prompt'] as const;

/** The picture is the base already, the user's own. */
const standsAsBase = (draft: ReturnType<typeof useDraftStore>, ref: DraftRef): boolean =>
  draft.base && !draft.baseApplied && draft.refs[0]?.id === ref.id;

/** The toast of an area set as the base's: the frame's name is said where it is known. */
const areaToast = (name: string | undefined): string =>
  name === undefined ? w().common.areaSet : w().common.areaSetNamed(name);

/** What the viewer set on the base beside the picture: the painted area, the layout boxes (an empty list takes the old ones off) and the frame's name. */
interface BaseSet {
  mask?: MaskRef | undefined;
  boxes?: LayoutBoxes | undefined;
  name?: string | undefined;
}

/** The toast of a base made: «Кадр → База», or, where the viewer set an area or boxes on it, that they are set (the area's words win), with its frame. */
function baseToast(first: DraftRef, set: BaseSet) {
  if (set.mask === undefined && (set.boxes?.length ?? 0) === 0) {
    return { text: w().web.features.compose.frameTo(refChipLabel(0, true)), mark: 'base' as const };
  }
  const text = set.mask === undefined ? w().web.features.compose.boxesSet : areaToast(set.name);
  return { text, frames: [first.id] };
}

/**
 * A picture made the zone's «База», by «Правити» or a drop on «База»: it becomes the first reference and edit mode is
 * on (off, it turns on as the toggle does; on, the old base is replaced: it leaves the row with its painted area), and the prompt takes focus with its text selected, so
 * the instruction typed next replaces the old words instead of joining them.
 * It is the user's own base now, so one the parameters applied stops counting (`baseApplied`). One picture is carried when this area is
 * offered, so the first one is taken. One toast: «Скасувати» swaps the row, the mode, the style chip and the prompt back (`swapFlips`). Tells whether
 * the base was made: the picture that already is the base only says so, and «Правити» (`edits`) still takes the prompt's focus then,
 * while a drop on «База» leaves everything as it is.
 * With `mask` (the viewer confirmed a painted area, «Правити ділянку») the area joins the base, even one that stands already; the toast says so,
 * with the frame's `name` when it is known, and its row is about the base frame. With `boxes` (the viewer confirmed the layout boxes, none among
 * them is an empty list that takes the old ones off) they stand with the base as the area does, and the toast names the boxes when no area came.
 */
function makeBase(
  draft: ReturnType<typeof useDraftStore>,
  items: readonly DraftRef[],
  how: BaseSet & { edits?: boolean } = {},
): boolean {
  const [first] = items;
  if (first === undefined) {
    return false;
  }
  if (how.mask === undefined && how.boxes === undefined && standsAsBase(draft, first)) {
    showToast({ text: w().common.alreadyBase });
    if (how.edits === true) {
      draft.focusPrompt(true);
    }
    return false;
  }
  const before = snapshotParams(draft, BASE_KEYS);
  draft.addRefs([first], true);
  if (how.mask !== undefined) {
    draft.mask = how.mask;
  }
  if (how.boxes !== undefined) {
    draft.boxes = how.boxes;
  }
  draft.focusPrompt(true);
  showToast({ ...baseToast(first, how), ...draftFlips(draft, BASE_KEYS, before) });
  return true;
}

/** The text fields «Промт у поле» changes: the prompt, the negative, whether the negative is open and the style chip. */
interface PromptFields {
  prompt: string;
  negative: string;
  on: boolean;
  style: string;
}

const promptFields = (draft: ReturnType<typeof useDraftStore>): PromptFields => ({
  prompt: draft.prompt,
  negative: draft.negative,
  on: draft.negativeOn,
  style: draft.style,
});

/**
 * What a door takes from a frame's texts it takes whole: the frame's style becomes the chip. A frame with no style
 * leaves the chip alone (a chip stays until it is taken off); only «Застосувати параметри», an exact copy, takes it off. «Правити» (and a frame
 * dropped on «База») and «Промт у поле» call this with the frame their request came from.
 */
function takeStyle(draft: ReturnType<typeof useDraftStore>, frame: GeneratedFrame): void {
  if (frame.style !== undefined && frame.style.trim() !== '') {
    draft.style = frame.style;
  }
}

/**
 * A frame made the base ({@link makeBase}, «Правити» and a drop on «База»): the style of the frame's request becomes the chip
 * ({@link takeStyle}). The base stands at once; the chip follows when the frame is read, under the same «Скасувати».
 */
async function baseFromFrame(
  client: StudioClient,
  draft: ReturnType<typeof useDraftStore>,
  id: FrameId,
  how: BaseSet & { inSession: boolean; edits?: boolean },
): Promise<void> {
  // a mask of the anonymous session is the session's, like its base
  const mask = how.mask === undefined ? undefined : markSessionMask(how.mask, how.inSession);
  if (
    !makeBase(draft, markSession([frameRef(id)], how.inSession), {
      edits: how.edits === true,
      mask,
      boxes: how.boxes,
      name: how.name,
    })
  ) {
    return;
  }
  try {
    const source = await requestSourceFrameOf(client, await client.frames.get({ id }));
    // «Скасувати» may have come before the read: a base no longer there brings no chip
    if (source !== undefined && draft.refs[0]?.id === id) {
      quiet(() => {
        takeStyle(draft, source);
      });
    }
  } catch {
    // the base already stands; a frame that cannot be read leaves the chip as it was, and the user sees the failure elsewhere
  }
}

/**
 * The flips of «Промт у поле»: they swap the fields that stand now for `before`. The negative is a field of the panel's burst
 * row, but this act has its own row, so the writes run under `quiet`.
 */
function promptFieldFlips(
  draft: ReturnType<typeof useDraftStore>,
  composer: Composer,
  before: PromptFields,
) {
  return swapFlips(before, {
    read: () => promptFields(draft),
    write: (value) => {
      quiet(() => {
        draft.prompt = value.prompt;
        draft.negative = value.negative;
        draft.style = value.style;
        composer.setNegative(value.on);
      });
    },
  });
}

/** The pictures join the references; a zone that holds only the base takes the first in its place. One toast with «Скасувати». */
function joinRefs(composer: Composer, draft: ReturnType<typeof useDraftStore>, items: DraftRef[]) {
  const [first] = items;
  if (first !== undefined && replacesBase(composer, draft)) {
    replaceBase(draft, first);
  } else if (items.length > 0) {
    const { added, existing } = draft.addRefs(items);
    announceAdd(draft, added, existing, baseOn(composer.info.value, draft.base));
  }
}

/**
 * How frames and files get into the draft: the gallery's intents (`ref`, `prompt`, `edit`) and
 * the drops on the prompt and the references zone end here. Every add is one toast with «Скасувати»
 * («Перетягування»); a frame already there is not added twice. `composer` is the panel's.
 */
export function useIntake(composer: Composer) {
  const { client } = useStudioApi();
  const draft = useDraftStore();
  const scope = useProjectScope();
  const anonymous = useScopeAnonymous();
  const { paramsFromFrame } = useApplyParams(composer);

  /** «У референси»: the frames join the references. */
  function addFrames(ids: readonly FrameId[]): void {
    if (refused(composer) || stackFull(composer, draft, ids)) {
      return;
    }
    joinRefs(composer, draft, markSession(ids.map(frameRef), anonymous.value));
  }

  /**
   * «Правити»: the frame becomes the base of an edit and the prompt waits for the instruction. With a painted area (`mask`, «Правити ділянку»,
   * confirmed in the viewer) the area joins the base, and so do the layout `boxes` the viewer confirmed (a model that takes none is not asked).
   */
  const editFrame = (id: FrameId, set: BaseSet = {}): Promise<void> =>
    refused(composer, set.mask !== undefined)
      ? Promise.resolve()
      : baseFromFrame(client, draft, id, { inSession: anonymous.value, edits: true, ...set });

  /** «Промт у поле»: the frame's prompt, negative and style replace the fields; «Скасувати» brings the old ones back. */
  async function promptFromFrame(id: FrameId): Promise<void> {
    try {
      const frame = await requestSourceFrameOf(client, await client.frames.get({ id }));
      if (frame === undefined) {
        // an imported picture has no prompt (its row and key are hidden); a procedure's frame whose chain broke is told
        showToast({ text: noParamsText() });
        return;
      }
      const before = promptFields(draft);
      quiet(() => {
        draft.prompt = frame.prompt;
        takeStyle(draft, frame);
        if (frame.negative !== '' && composer.info.value?.supports.negative === true) {
          draft.negative = frame.negative;
          composer.setNegative(true);
        }
      });
      draft.focusPrompt();
      showToast({
        text: w().web.features.compose.promptTaken,
        mark: 'prompt' as const,
        ...promptFieldFlips(draft, composer, before),
      });
    } catch (error) {
      showToast(errorToast(error, w().web.features.compose.promptNotRead));
    }
  }

  /** Image files from the disk (a drop on the references zone, or its file dialog) join the references. */
  async function addFiles(files: readonly File[]): Promise<void> {
    if (refused(composer) || stackFull(composer, draft, NEW_FILE)) {
      return;
    }
    const items = await uploadFiles(client, scope.projectId.value, files);
    joinRefs(composer, draft, markSession(items, anonymous.value));
    discardUnheld(items, draft.refs);
  }

  /** Frames of the gallery dropped on «База»: a full stack does not refuse it (a base that was there is replaced; a first reference that was no base stays in the row). */
  function addFramesAsBase(ids: readonly FrameId[]): void {
    const [id] = ids;
    if (id !== undefined && !refused(composer)) {
      void baseFromFrame(client, draft, id, { inSession: anonymous.value });
    }
  }

  /** Files from the disk dropped on «База» (a file has no style to take). */
  async function addFilesAsBase(files: readonly File[]): Promise<void> {
    if (refused(composer)) {
      return;
    }
    const items = await uploadFiles(client, scope.projectId.value, files.slice(0, 1));
    makeBase(draft, markSession(items, anonymous.value));
    discardUnheld(items, draft.refs);
  }

  return {
    addFrames,
    removeRef: (id: string) => {
      removeRef(draft, id, baseOn(composer.info.value, draft.base));
    },
    editFrame,
    promptFromFrame,
    paramsFromFrame,
    addFiles,
    addFramesAsBase,
    addFilesAsBase,
  };
}
