import {
  baseModeOf,
  initModeOf,
  maskModeOf,
  modesHolding,
  namedInputsOf,
  namedModeOf,
  refModeOf,
  takesRefs,
  textModeOf,
} from '@onart/contracts';
import { w } from '../../shared/i18n/index.ts';

import type { ModelInfo, ModelModeInfo } from '@onart/contracts';

/** What the references of the draft do to the request. */
export interface ModeChoice {
  /** The mode the request is sent with. */
  mode: ModelModeInfo;
  /** How many of the draft's references the mode uses (the first ones); the rest are ignored. */
  used: number;
}

/** A mode that repaints an area of an init image: it takes both an init image and a mask (found by its inputs, never its name). */
const isMaskMode = (mode: ModelModeInfo): boolean => maskModeOf([mode]) !== undefined;

/**
 * Whether the model's one picture is its base: it starts a frame from an image (an init mode) and has no mode that takes references, so
 * the picture of the zone is always the base and there is nothing to switch.
 */
export const holdsOnlyBase = (info: ModelInfo): boolean =>
  initModeOf(info.modes) !== undefined && !info.modes.some(takesRefs);

/** Whether the first picture is the base of the frame: the user made it so, or the model has no other use for a picture. */
export const baseOn = (info: ModelInfo | undefined, base: boolean): boolean =>
  base || (info !== undefined && holdsOnlyBase(info));

/** A picture is in use as the init image of the picked mode (a start image, or the base of an area): the frame grows from it. */
export const growsFromPicture = (choice: ModeChoice | null): choice is ModeChoice =>
  choice !== null && choice.used > 0 && choice.mode.inputs.init;

/**
 * How many pictures `mode` takes in all, the base included: its references' limit, plus the base in a mode that grows from one (there the
 * limit counts the references after the base). Null where nothing limits them: a mode that takes no references and no picture.
 */
export const picturesTaken = (mode: ModelModeInfo): number | null =>
  mode.inputs.init ? 1 + (mode.inputs.refs?.max ?? 0) : (mode.inputs.refs?.max ?? null);

/** Whether the picked mode is a mask mode in use: the base is its init image and the frame is the base's own size. */
export const usesMask = (choice: ModeChoice | null): boolean =>
  choice !== null && choice.used > 0 && isMaskMode(choice.mode);

/**
 * The strength the picked mode starts its frame at, when it grows from a picture and takes one («Сила зміни»); undefined for any other
 * pick (an area repaints at full strength).
 */
export const ownStrength = (choice: ModeChoice | null): number | undefined =>
  growsFromPicture(choice) && !isMaskMode(choice.mode) ? choice.mode.inputs.strength : undefined;

/** The mode that grows from `mode`'s picture with `refCount` pictures held: it takes as many as it can, the base first. */
const pictureChoice = (mode: ModelModeInfo | undefined, refCount: number): ModeChoice | null =>
  mode === undefined ? null : { mode, used: Math.min(refCount, picturesTaken(mode) ?? 0) };

/** The mode that repaints the base's painted area, with the references it takes after the base; null for a model with none, or no base to paint on. */
const areaChoice = (info: ModelInfo, refCount: number, painted: boolean): ModeChoice | null =>
  pictureChoice(painted && refCount > 0 ? maskModeOf(info.modes) : undefined, refCount);

/** The mode that starts the frame from the base: the model's image-to-image mode, where the base is its start image; null otherwise. */
const startChoice = (info: ModelInfo, refCount: number, start: boolean): ModeChoice | null =>
  pictureChoice(start && refCount > 0 ? initModeOf(info.modes) : undefined, refCount);

/**
 * Picks the mode from what the draft holds, using only the inputs `models.list` describes (mode
 * names are open). No references: the model's first text-only mode. References: a mode that takes
 * them; when the model has several (Qwen's `edit` and `ref`), the first reference being the base of an
 * edit picks the one that edits from a base (`baseModeOf`: its frame has the first reference's proportion), otherwise
 * the other one (`refModeOf`) — the conventional names only break a tie between modes that
 * can. A model with no such mode ignores
 * the references (`used: 0`). With a painted area (`masked`) on the base, a mode that takes an init image and a mask wins: the base
 * is its init image and the other references follow (`used` counts the base too); a model with none ignores the area. Without one, a base
 * that is the start image (`start`, or a model whose only use of a picture is that: {@link holdsOnlyBase}) picks the image-to-image mode.
 * Null only for a model with no mode the panel can drive.
 */
export function pickMode(
  info: ModelInfo,
  refCount: number,
  base: boolean,
  { masked = false, start = false, names: held = [] }: PickFacts = {},
): ModeChoice | null {
  // a picture of an input the model takes in no mode stays in the draft unread, as a reference does on a model that takes none
  const taken = new Set(namedInputsOf(info.modes).map((input) => input.name));
  const names = held.filter((name) => taken.has(name));
  // a mode takes the named pictures the draft holds and holds every one it requires (`modesHolding`); the pick goes on among those as before
  const view = { ...info, modes: modesHolding(info.modes, names) };
  const based = baseOn(info, base);
  return (
    areaChoice(view, refCount, based && masked) ??
    startChoice(view, refCount, based && (start || holdsOnlyBase(info))) ??
    refsOrNamed(view, refCount, based, names)
  );
}

/** What `pickMode` reads beside the reference count and the base: a painted area, a start image, the names of the named inputs holding a picture. */
interface PickFacts {
  masked?: boolean;
  start?: boolean;
  names?: readonly string[];
}

/**
 * The mode the references pick, unless they use none and the draft holds named pictures: then the mode that takes those (it uses as
 * many references as it takes). A model whose references' mode would be the plain text one goes to the mode of the named input.
 */
function refsOrNamed(
  info: ModelInfo,
  refCount: number,
  base: boolean,
  names: readonly string[],
): ModeChoice | null {
  const refs = refsChoice(info, refCount, base);
  const mode = refs === null || refs.used === 0 ? namedModeOf(info.modes, names) : undefined;
  return mode === undefined ? refs : { mode, used: Math.min(refCount, mode.inputs.refs?.max ?? 0) };
}

/** The names of the named inputs a draft holds a picture for. */
export const heldNames = (images: Readonly<Record<string, readonly unknown[]>>): string[] =>
  Object.entries(images).flatMap(([name, list]) => (list.length > 0 ? [name] : []));

/** The mode the references pick (no painted area): the plain text mode, or the one that takes the references, as many as it uses. */
function refsChoice(info: ModelInfo, refCount: number, base: boolean): ModeChoice | null {
  const plain = textModeOf(info.modes) ?? null;
  const mode =
    refCount === 0
      ? undefined
      : ((base ? baseModeOf(info.modes) : undefined) ?? refModeOf(info.modes));
  const refs = mode?.inputs.refs;
  if (mode === undefined || refs === null || refs === undefined) {
    return plain === null ? null : { mode: plain, used: 0 };
  }
  return { mode, used: Math.min(refCount, refs.max) };
}

/** What `pickMode` reads of the draft: the references, whether the first is the base, the base's painted area and whether it is the start image. */
interface ModeDraft {
  refs: readonly unknown[];
  base: boolean;
  mask: unknown;
  startImage: boolean;
  /** The pictures of the named inputs, by name. */
  images: Readonly<Record<string, readonly unknown[]>>;
}

/** The mode the draft's references pick on `info` (the panel's own reading, for a screen that has no composer). */
export const draftMode = (info: ModelInfo, draft: ModeDraft): ModeChoice | null =>
  pickMode(info, draft.refs.length, draft.base, {
    masked: draft.mask !== null,
    start: draft.startImage,
    names: heldNames(draft.images),
  });

/**
 * Whether the frame's proportion comes from the first picture (an edit, a start image or an area): the picked mode takes it from the first
 * reference, or grows from a picture in use (the base's own size for an area, its proportion for a start image). The ratio tiles and an
 * explicit width × height count for nothing until the user chooses a shape; the studio's `generate.size` answers the size.
 */
export const followsRef = (choice: ModeChoice | null): boolean =>
  choice !== null &&
  choice.used > 0 &&
  (choice.mode.inputs.size === 'firstRef' || choice.mode.inputs.init);

/**
 * Whether the base of an edit changes what the model does: it has a mode that edits from a base (`baseModeOf`, read from its
 * inputs). Without one, a base would only rename the first chip.
 */
export const editsWithBase = (info: ModelInfo): boolean => baseModeOf(info.modes) !== undefined;

/** The chip text of reference `index`: «База» while the first one is the base of an edit, else «Зобр. N». */
export const refChipLabel = (index: number, base: boolean): string =>
  index === 0 && base
    ? w().web.features.compose.chip.base
    : w().web.features.compose.chip.image(index + 1);

/** The toast of a picture that is among the references already, by its caption («Зобр. 2», «База»). */
export const alreadyInRefs = (label: string): string =>
  w().web.features.compose.refs.alreadyIn(label);

/**
 * Whether the model takes a picture in the zone at all: a mode that takes references (no init image, no mask), or one that starts a frame
 * from an image. A text-only model ignores any the draft holds.
 */
export const takesReferences = (info: ModelInfo): boolean =>
  info.modes.some(takesRefs) || initModeOf(info.modes) !== undefined;

/**
 * Whether the model has no mode without a picture (an edit-only one) and the draft holds none: `pickMode` has no mode to answer
 * until a reference comes, and the references zone says so ({@link modelNeedsPicture}).
 */
export const needsPicture = (info: ModelInfo, refCount: number): boolean =>
  refCount === 0 && textModeOf(info.modes) === undefined && takesReferences(info);

/** What the references zone says while {@link needsPicture}. */
export const modelNeedsPicture = (): string => w().web.features.compose.refs.needsPicture;

/** What the references zone says (and a refused add repeats) where the model takes no references. */
export const modelTakesNoRefs = (): string => w().web.features.compose.refs.takesNone;

/** What the references zone says (and a refused drop repeats) when the picked mode already holds all the references it takes. */
export const refsFull = (): string => w().web.features.compose.refs.full;

/** How many pictures the picked mode takes in all, the base included (`used` counts the same way); null where nothing limits them: no mode, or one that takes none. */
export const refLimit = (choice: ModeChoice | null): number | null =>
  choice === null ? null : picturesTaken(choice.mode);

/** What the viewer's «У референси» says when every picture it would add is among the references already. */
export const alreadyThere = (): string => w().web.features.compose.refs.alreadyThere;
