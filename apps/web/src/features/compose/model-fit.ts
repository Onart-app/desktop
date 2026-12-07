import { initModeOf, maskModeOf, namedInputsOf } from '@onart/contracts';

import { knobWord } from '../../shared/lib/index.ts';
import { editsWithBase, heldNames, pickMode, picturesTaken, refChipLabel } from './mode.ts';
import { w } from '../../shared/i18n/index.ts';

import type { MaskRef } from '../../entities/frame/index.ts';
import type { DraftRef } from './draft-logic.ts';
import type { LoraSetting } from './profiles.ts';
import type { ModelInfo } from '@onart/contracts';

/** What the draft holds that a model may not take: the references and the base's marks, the named pictures, the start image and the LoRAs. */
export interface HeldFit {
  refs: readonly DraftRef[];
  /** The first reference is the base of an edit. */
  base: boolean;
  baseApplied: boolean;
  /** The area painted on the base. */
  mask: MaskRef | null;
  startImage: boolean;
  /** The named inputs' pictures, by name. */
  images: Readonly<Record<string, readonly DraftRef[]>>;
  loras: readonly LoraSetting[];
}

/** What a model switch leaves of the draft's pictures: the values to write, and what went, in the words of the toast. */
export interface ModelFit {
  values: {
    refs: DraftRef[];
    base: boolean;
    baseApplied: boolean;
    mask: MaskRef | null;
    images: Record<string, DraftRef[]>;
  };
  /** The parts that left, in the order the panel shows them; empty: the model takes everything the draft holds. */
  dropped: string[];
}

/**
 * The most pictures the model takes in all, the base included, in the mode the draft would pick on it (`pickMode`: the base and its area
 * pick an area or an image-to-image mode, the others a mode with references); 0 for a model with no use for a picture.
 */
const picturesOf = (
  info: ModelInfo,
  facts: { count: number; base: boolean; masked: boolean; start: boolean; names: string[] },
): number => {
  const choice = pickMode(info, facts.count, facts.base, facts);
  return choice === null ? 0 : (picturesTaken(choice.mode) ?? 0);
};

/** Whether the model can edit from a base: a mode that edits from the first reference, or one that grows from a picture (image to image, an area). */
const takesBase = (info: ModelInfo): boolean =>
  editsWithBase(info) ||
  initModeOf(info.modes) !== undefined ||
  maskModeOf(info.modes) !== undefined;

/** The named pictures the model takes: an input it has no mode for goes whole, the others keep what the input takes. */
function fitImages(
  info: ModelInfo,
  held: HeldFit['images'],
): { kept: Record<string, DraftRef[]>; dropped: string[] } {
  const takes = new Map(namedInputsOf(info.modes).map((input) => [input.name, input.max]));
  const kept: Record<string, DraftRef[]> = {};
  const dropped: string[] = [];
  for (const [name, list] of Object.entries(held)) {
    const keep = list.slice(0, takes.get(name) ?? 0);
    if (keep.length > 0) {
      kept[name] = keep;
    }
    if (keep.length < list.length) {
      dropped.push(`${knobWord(name, 'image')} (${String(list.length - keep.length)})`);
    }
  }
  return { kept, dropped };
}

/** The base, its area and the references the model takes: the values to write, and how many references went. */
function fitPictures(
  info: ModelInfo,
  held: HeldFit,
  names: string[],
): { values: Omit<ModelFit['values'], 'images'>; lostRefs: number } {
  const baseGoes = held.base && held.refs.length > 0 && !takesBase(info);
  const standing = baseGoes ? held.refs.slice(1) : held.refs;
  const based = held.base && !baseGoes && standing.length > 0;
  const mask = based && maskModeOf(info.modes) !== undefined ? held.mask : null;
  // the switch itself clears the start image (`modelSettings`), so the mode is picked without it
  const room = picturesOf(info, {
    count: standing.length,
    base: based,
    masked: mask !== null,
    start: false,
    names,
  });
  const refs = standing.slice(0, room);
  const base = based && refs.length > 0;
  return {
    values: {
      refs: [...refs],
      base,
      baseApplied: held.baseApplied && base,
      mask: base ? mask : null,
    },
    lostRefs: standing.length - refs.length,
  };
}

/** The words of what went from the references, the base and the start image, in the order the panel shows them. */
function droppedPictures(
  info: ModelInfo,
  held: HeldFit,
  kept: Pick<ModelFit['values'], 'base' | 'mask'>,
  lostRefs: number,
): string[] {
  return [
    ...(held.base && !kept.base && held.refs.length > 0 ? [refChipLabel(0, true)] : []),
    ...(held.mask !== null && kept.mask === null ? [w().common.area] : []),
    ...(lostRefs > 0 ? [w().web.features.compose.refs.lost(lostRefs)] : []),
    ...(held.startImage && initModeOf(info.modes) === undefined
      ? [w().common.startWords.image]
      : []),
  ];
}

/**
 * What of the draft's pictures a model takes (the model switch): a base goes where the model cannot edit from one, the area where it has
 * no area mode, the references past the pictures the mode the draft would pick takes (every one where it takes none), the start image where it
 * has no image-to-image mode (said only: the switch clears it anyway), a named input's pictures where it has no such input or past what it
 * takes. A LoRA never carries over to another model, so those held go too. Read from the model's modes only (`models.list`), never its name;
 * what the model takes stays as it was.
 */
export function fitToModel(info: ModelInfo, held: HeldFit): ModelFit {
  const images = fitImages(info, held.images);
  const { values, lostRefs } = fitPictures(info, held, heldNames(images.kept));
  return {
    values: { ...values, images: images.kept },
    dropped: [
      ...droppedPictures(info, held, values, lostRefs),
      ...images.dropped,
      ...(held.loras.length > 0 ? [`${w().common.lora} (${String(held.loras.length)})`] : []),
    ],
  };
}
