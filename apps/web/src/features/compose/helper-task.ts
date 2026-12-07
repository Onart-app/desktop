import { editsFromBase } from '@onart/contracts';
import { computed } from 'vue';

import { useLlmTasks, useQueuePaused } from '../../entities/frame/index.ts';
import { errorCode, newLlmTaskId } from '../../shared/lib/index.ts';
import { useDraftStore } from './draft-store.ts';
import { helperReason } from './error-text.ts';
import { baseOn, draftMode, growsFromPicture, holdsOnlyBase, usesMask } from './mode.ts';
import { language, w } from '../../shared/i18n/index.ts';

import type { ModeChoice } from './mode.ts';
import type {
  AssetId,
  FrameId,
  LlmTaskId,
  ModelInfo,
  PromptCorrectInput,
  PromptPicture,
} from '@onart/contracts';
import type { ToastAction } from '../../shared/ui/index.ts';
import type { ComputedRef } from 'vue';

/**
 * The draft's model and LoRAs as a helper call sends them: `model` always (the assistant writes for the model the
 * panel holds), and `loras` (names and strengths) when the draft has any. The studio gathers each LoRA's trigger words and
 * card notes itself; a LoRA it cannot find or the model cannot take is skipped there.
 */
export function helperLoras(
  draft: Pick<ReturnType<typeof useDraftStore>, 'modelId' | 'loras'>,
): Pick<PromptCorrectInput, 'model' | 'loras'> {
  if (draft.modelId === null) {
    return {};
  }
  return draft.loras.length === 0
    ? { model: draft.modelId }
    : {
        model: draft.modelId,
        loras: draft.loras.map(({ name, strength }) => ({ name, strength })),
      };
}

/** The panel's pictures as `helperPictures` reads them: the chips of the references and of each named input, and what decides the base. */
type PicturesDraft = Pick<ReturnType<typeof useDraftStore>, 'base' | 'startImage' | 'mask'> & {
  refs: readonly { id: FrameId | AssetId }[];
  images: Readonly<Record<string, readonly { id: FrameId | AssetId }[]>>;
};

/**
 * The base or start picture of the request: a start picture when the mode grows from a picture and the draft holds a start image (or
 * only a base), else the base, which carries the painted area when the mode edits by mask: the helper sees its contour in red (the
 * request sends the same mask).
 */
function basePicture(
  draft: PicturesDraft,
  info: ModelInfo,
  picked: ModeChoice,
  image: FrameId | AssetId,
): PromptPicture {
  const grows: boolean = growsFromPicture(picked);
  if (grows && (draft.startImage || holdsOnlyBase(info))) {
    return { role: 'start', image };
  }
  return {
    role: 'base',
    image,
    ...(usesMask(picked) && draft.mask !== null ? { area: draft.mask.id } : {}),
  };
}

/** The picked mode's references as pictures: the base or start picture when the first reference is one, then the others as references. */
function referencePictures(
  draft: PicturesDraft,
  info: ModelInfo,
  picked: ModeChoice,
): { base: PromptPicture[]; references: PromptPicture[] } {
  // annotated, so a false answer of the guard does not narrow the mode away
  const grows: boolean = growsFromPicture(picked);
  const [first, ...others] = draft.refs.slice(0, picked.used).map(({ id }) => id);
  const isBase =
    first !== undefined && baseOn(info, draft.base) && (grows || editsFromBase(picked.mode));
  const references = (isBase ? others : [first, ...others]).flatMap((id) =>
    id === undefined ? [] : [{ role: 'reference' as const, image: id }],
  );
  return { base: isBase ? [basePicture(draft, info, picked, first)] : [], references };
}

/** The picked mode's named inputs as pictures: the style picture apart, every other input as one. */
function namedPictures(
  draft: PicturesDraft,
  picked: ModeChoice,
): { inputs: PromptPicture[]; style: PromptPicture[] } {
  const named = (picked.mode.inputs.images ?? []).flatMap(({ name, max }) =>
    (draft.images[name] ?? []).slice(0, max).map(({ id }) => ({ name, id })),
  );
  const of = (role: 'input' | 'style', keep: (name: string) => boolean): PromptPicture[] =>
    named.filter(({ name }) => keep(name)).map(({ id }) => ({ role, image: id }));
  return {
    inputs: of('input', (name) => name !== 'style'),
    style: of('style', (name) => name === 'style'),
  };
}

/**
 * The pictures of the draft's request as a helper call sends them: the ones the mode the panel picks takes, in its order,
 * each with what it is: the base (with its painted area, when the mode edits by mask; or, for an image-to-image, the start picture), the named inputs, the references, then the style
 * picture. A model that takes none gets none, as a request would. The studio's switch of the mode and the helper's context decide how
 * many reach the model; nothing here counts them.
 */
export function helperPictures(
  draft: PicturesDraft,
  info: ModelInfo | undefined,
): Pick<PromptCorrectInput, 'pictures'> {
  const picked = info === undefined ? null : draftMode(info, draft);
  if (info === undefined || picked === null) {
    return {};
  }
  const { base, references } = referencePictures(draft, info, picked);
  const { inputs, style } = namedPictures(draft, picked);
  const pictures = [...base, ...inputs, ...references, ...style];
  return pictures.length === 0 ? {} : { pictures };
}

/**
 * The helper's sampling values the draft carries: `{ sampling }` when the user moved any in «Детальніше» →
 * «Асистент», else nothing, so a call without them is the call it always was.
 */
export function helperSamplingOf(
  draft: Pick<ReturnType<typeof useDraftStore>, 'helperSampling'>,
): Pick<PromptCorrectInput, 'sampling'> {
  return Object.keys(draft.helperSampling).length === 0
    ? {}
    : { sampling: { ...draft.helperSampling } };
}

/** What the toast says when the user (or the queue) took the helper's call off: nothing was applied. */
export const helperCancelledText = (): string => w().web.features.compose.helper.cancelled;

/**
 * Where the helper call the draft is waiting on (✦ or «Промт із зображення») stands: `idle` with none,
 * `waiting` while its queue task waits for the GPU, `paused` while it waits for the paused queue (it runs again on resume, nothing
 * failed), `running` otherwise. A call the queue does not list yet counts as running: the studio lists it the moment it gets there.
 */
export function useHelperPhase(): ComputedRef<'idle' | 'waiting' | 'paused' | 'running'> {
  const draft = useDraftStore();
  const tasks = useLlmTasks();
  const paused = useQueuePaused();
  return computed(() => {
    if (!draft.helperBusy) {
      return 'idle';
    }
    const own = tasks.value.find((task) => task.id === draft.helperTaskId);
    if (own?.state !== 'waiting') {
      return 'running';
    }
    return paused.value ? 'paused' : 'waiting';
  });
}

/** The helper's two marks of a panel: `draft.pinned()` is one, so a call that ends after a switch of workspace clears the marks of the panel that made it. */
type HelperMarks = Pick<ReturnType<typeof useDraftStore>, 'helperBusy' | 'helperTaskId'>;

/**
 * Marks the language model busy and gives the call its queue id (send it as `taskId`). The model does one job
 * at a time, so callers check `draft.helperBusy` first; `endHelperCall` clears both marks. Pass the panel's own marks (`draft.pinned()`).
 */
export function beginHelperCall(draft: HelperMarks): LlmTaskId {
  const id = newLlmTaskId();
  draft.helperBusy = true;
  draft.helperTaskId = id;
  return id;
}

/** Clears what `beginHelperCall` set. */
export function endHelperCall(draft: HelperMarks): void {
  draft.helperBusy = false;
  draft.helperTaskId = null;
}

/** The call was taken off the queue or aborted (`llm.cancel`, a stopping studio): nothing to apply, no error to show. */
export function helperCancelled(error: unknown): boolean {
  return errorCode(error) === 'CANCELLED';
}

/** The «Асистент» button of a toast (`showToast`'s `action`): its label and what presses it. */
interface LlmFix {
  action?: ToastAction;
}

/**
 * The button a failed helper call's toast carries: «Асистент» when the studio runs the model itself and cannot answer
 * — no model picked, the start failed, no engine — and the caller can open the section (`open`; a phone cannot, so it passes none).
 * When the helper is only not in memory (`not-loaded`), the button is «У памʼять» and runs `retry` (the caller's load and
 * re-send, `loadHelperAndRetry`). Spread it into the toast beside its text.
 */
export function llmFix(error: unknown, open: (() => void) | undefined, retry?: () => void): LlmFix {
  const reason = helperReason(error);
  if (reason === 'not-loaded') {
    return retry === undefined ? {} : { action: { label: w().common.toMemory, run: retry } };
  }
  return open !== undefined && reason !== null
    ? { action: { label: w().common.assistant, run: open } }
    : {};
}

/** Whether {@link llmFix} would send the user to the «Асистент» section but the caller has no way to open it (another device): the toast then says the fact and «Лише з ПК». */
export function llmFixIsPcOnly(error: unknown, open: (() => void) | undefined): boolean {
  const reason = helperReason(error);
  return open === undefined && reason !== null && reason !== 'not-loaded';
}

/** The language a helper call asks its note in: the window's own, so the note and the toast around it read alike. */
export const helperLanguage = (): Pick<PromptCorrectInput, 'language'> => ({
  language: language.value,
});

/** The model's note with the studio's line on the pictures after it, when the answer says how many it saw or that it cannot see. */
export function helperNote(answer: {
  note?: string | undefined;
  pictures?: { seen: number; given: number } | undefined;
  blind?: true | undefined;
}): string {
  const words = w().web.features.compose.helperNote;
  const fact =
    answer.blind === true
      ? words.blind
      : answer.pictures === undefined
        ? ''
        : words.seen(answer.pictures.seen, answer.pictures.given);
  return [answer.note?.trim() ?? '', fact].filter((part) => part !== '').join(' ');
}
