import { DEFAULT_ASPECT, fitSizeInto, ownChoice } from '@onart/contracts';

import { assetFileUrl, frameFileUrl, moveItem } from '../../shared/lib/index.ts';
import { w } from '../../shared/i18n/index.ts';

import type { MaskRef } from '../../entities/frame/index.ts';
import type { LoraSetting } from './profiles.ts';
import type { Size } from './size.ts';
import type { AssetId, FrameId, KnobValues, LayoutBox, ModelInfo } from '@onart/contracts';

/** One reference image of the draft: a frame of the gallery or an imported file. */
export interface DraftRef {
  kind: 'frame' | 'asset';
  id: FrameId | AssetId;
  /** The file's name, for an imported reference. */
  name: string;
  /** The thumbnail URL (a frame preview, or the object URL of the file). */
  thumb: string;
  /** The picture belongs to the anonymous session (it was taken while the page showed it): it never follows into a normal project. */
  session?: true;
}

/** The thumbnail width of a reference chip. */
const THUMB_WIDTH = 256;

/** A reference chip for a frame of the gallery. */
export const frameRef = (id: FrameId): DraftRef => ({
  kind: 'frame',
  id,
  name: w().web.features.compose.chip.frame,
  thumb: frameFileUrl(id, { w: THUMB_WIDTH }),
});

/**
 * A reference chip for an imported file that a stored request names by its id alone (an uploaded picture, or one that came from
 * another project): its thumbnail is the studio's own `GET /assets/<id>`, so the reference shows its picture and not an empty circle.
 */
export const assetRef = (id: AssetId): DraftRef => ({
  kind: 'asset',
  id,
  name: w().web.features.compose.chip.asset,
  thumb: assetFileUrl(id),
});

/** A reference chip for a file that was just uploaded (`assets.upload`): its name and a thumbnail from the file itself. */
export const uploadedRef = (asset: { id: AssetId; name: string }, file: File): DraftRef => ({
  kind: 'asset',
  id: asset.id,
  name: asset.name,
  thumb: URL.createObjectURL(file),
});

/** The object URL of a reference's thumbnail (made by `uploadedRef`), or undefined: a frame's or a stored asset's thumbnail is the studio's URL, not ours to revoke. */
export const objectUrlOf = (ref: DraftRef): string | undefined =>
  ref.thumb.startsWith('blob:') ? ref.thumb : undefined;

/** When an object URL entered the draft, and when it was first seen out of the references (null: it stands in them). */
export interface HeldUrl {
  since: number;
  left: number | null;
}

/** The URLs the draft still owns after a sweep, and the ones to revoke. */
export interface UrlSweep {
  held: Map<string, HeldUrl>;
  revoke: string[];
}

/**
 * Which object URLs the draft still needs: one stands while a reference holds it, and after it left while a live row of the
 * action history was recorded in the time it was in the draft, as that row's «Скасувати» or «Повернути» can bring the reference back.
 * Any other is revoked. `left` is the time of the sweep that first saw the URL gone (the removal's row is recorded before then).
 */
export function sweepUrls(
  held: ReadonlyMap<string, HeldUrl>,
  refs: readonly DraftRef[],
  rows: readonly { at: number; state: string }[],
  now: number,
): UrlSweep {
  const inDraft = new Set(refs.flatMap((ref) => objectUrlOf(ref) ?? []));
  const next = new Map<string, HeldUrl>();
  const revoke: string[] = [];
  for (const url of inDraft) {
    next.set(url, { since: held.get(url)?.since ?? now, left: null });
  }
  for (const [url, info] of held) {
    if (inDraft.has(url)) {
      continue;
    }
    const left = info.left ?? now;
    if (rows.some((row) => row.state !== 'dead' && row.at >= info.since && row.at <= left)) {
      next.set(url, { since: info.since, left });
    } else {
      revoke.push(url);
    }
  }
  return { held: next, revoke };
}

/** The references of the draft and whether the first one is the base of an edit. */
export interface RefList {
  refs: DraftRef[];
  base: boolean;
}

/** The result of adding references: the new list, the refs really added, and where a duplicate already sat. */
export interface RefsAdded extends RefList {
  added: DraftRef[];
  existing: number | null;
}

/**
 * `items` joined to the references. One already there is not added twice (its place comes back as `existing`). With `asBase` the item
 * (or the one already there) goes to the front and the first reference becomes the base of an edit; a base that was there is replaced:
 * it leaves the references, never staying among them as one (`setRefs` takes its painted area with it).
 */
export function addToRefs(list: RefList, items: readonly DraftRef[], asBase: boolean): RefsAdded {
  const refs = [...list.refs];
  const oldBase = asBase && list.base ? refs[0] : undefined;
  if (oldBase !== undefined && !items.some((item) => item.id === oldBase.id)) {
    refs.shift();
  }
  const added: DraftRef[] = [];
  let existing: number | null = null;
  for (const item of items) {
    const at = refs.findIndex((entry) => entry.id === item.id);
    if (at >= 0) {
      existing = at;
      if (asBase) {
        refs.unshift(...refs.splice(at, 1));
      }
    } else {
      refs[asBase ? 'unshift' : 'push'](item);
      added.push(item);
    }
  }
  return { refs, base: asBase || list.base, added, existing };
}

/**
 * The references without these ids. Edit mode (`base`) goes with the base: when the first reference is removed while it is on, the next
 * picture was never chosen to be edited, so the mode drops (undoing the removal brings both back); a reference after the base leaves it.
 */
export function removeFromRefs(list: RefList, ids: readonly string[]): RefList {
  const refs = list.refs.filter((entry) => !ids.includes(entry.id));
  const first = list.refs[0];
  const baseGone = first !== undefined && ids.includes(first.id);
  return { refs, base: list.base && refs.length > 0 && !baseGone };
}

/**
 * The painted area after the references went from `before` to `after`: it stays only with its base, the same first picture with edit mode on;
 * a base that is replaced, removed or switched off takes it away.
 */
export function maskAfter(
  mask: MaskRef | null,
  before: readonly DraftRef[],
  after: RefList,
): MaskRef | null {
  return keepsBase(before, after) ? mask : null;
}

/** The layout boxes after the references went from `before` to `after`: they stay only with their base, as the painted area does. */
export function boxesAfter(
  boxes: readonly LayoutBox[],
  before: readonly DraftRef[],
  after: RefList,
): LayoutBox[] {
  return keepsBase(before, after) ? [...boxes] : [];
}

/** The same first picture is still the base. */
const keepsBase = (before: readonly DraftRef[], after: RefList): boolean =>
  after.base && before[0]?.id === after.refs[0]?.id;

/** `items` marked as pictures of the anonymous session when `inSession`, as they are otherwise. */
export function markSession(items: readonly DraftRef[], inSession: boolean): DraftRef[] {
  return inSession ? items.map((item) => ({ ...item, session: true })) : [...items];
}

/** `mask` marked as a file of the anonymous session when `inSession`, as it is otherwise. */
export function markSessionMask(mask: MaskRef, inSession: boolean): MaskRef {
  return inSession ? { ...mask, session: true } : mask;
}

/** The references with `item` put back at place `index` (undoing a removal); `base` turns edit mode back on when it was on. */
export function restoreToRefs(
  list: RefList,
  item: DraftRef,
  index: number,
  base: boolean,
): RefList {
  if (list.refs.some((entry) => entry.id === item.id)) {
    return list;
  }
  const refs = [...list.refs];
  refs.splice(Math.min(Math.max(index, 0), refs.length), 0, item);
  return { refs, base: list.base || base };
}

/** The references with the one at `from` dragged to place `to` (clamped to the row, `moveItem`); edit mode stays, so the new first one is the base. */
export function moveInRefs(list: RefList, from: number, to: number): RefList {
  return { refs: moveItem(list.refs, from, to), base: list.base };
}

/**
 * Whether the base «Застосувати параметри» set still counts as applied once the references went from `before` to
 * `after`: only while the first reference is the one it named. A draft with no base applied stays so.
 */
export function baseAppliedAfter(
  applied: boolean,
  before: readonly DraftRef[],
  after: readonly DraftRef[],
): boolean {
  const first = before[0]?.id;
  return applied && first !== undefined && after[0]?.id === first;
}

/** What a model change decides about the panel. */
export interface ModelSettings {
  modelId: string;
  sampler: string | null;
  scheduler: string | null;
  /** The model's own knobs belong to a model: a switch clears them. */
  params: KnobValues;
  /** The start image and its strength belong to the model they were chosen for: a switch clears them. */
  startImage: boolean;
  strength: number | null;
  loras: LoraSetting[];
  aspect: string;
  negativeOn: boolean;
  transparent: boolean;
}

/**
 * The panel after switching to `info`: LoRAs and the model's own knobs belong to a model so they go, sampler and scheduler start at
 * the model's first offer, the aspect stays if the model offers it (else 1:1, else its first), and what the
 * model cannot do (the negative prompt, transparency) is switched off. The references and the named pictures stay, as the user put them.
 */
export function modelSettings(
  info: ModelInfo,
  current: { aspect: string; negativeOn: boolean; transparent: boolean },
): ModelSettings {
  const fallback = info.aspects.includes(DEFAULT_ASPECT)
    ? DEFAULT_ASPECT
    : (info.aspects[0] ?? DEFAULT_ASPECT);
  return {
    modelId: info.id,
    sampler: ownChoice(info, 'sampler'),
    scheduler: ownChoice(info, 'scheduler'),
    params: {},
    startImage: false,
    strength: null,
    loras: [],
    aspect: info.aspects.includes(current.aspect) ? current.aspect : fallback,
    negativeOn: info.supports.negative && current.negativeOn,
    transparent: info.supports.transparent && current.transparent,
  };
}

/** The panel's numbers a model change may carry over to the new model. */
export interface CarriedOver {
  steps: number;
  size: Size | null;
  sizeLocked: boolean;
  sizeRatio: number | null;
  sizeBase: number | null;
  sizeLong: boolean;
}

/**
 * What the panel held that the new model `info` can hold too, when the model is switched: the steps if they are in its range, and the
 * size that was set (the sides, or the «Розмір») clamped to the sides it allows. Anything the model cannot take is absent, and the
 * profile's own value stands. The seed, the prompts and the aspect do not depend on the model and stay as they are.
 */
export function carriedOver(before: CarriedOver, info: ModelInfo): Partial<CarriedOver> {
  const kept: Partial<CarriedOver> = {};
  if (before.steps >= info.steps.min && before.steps <= info.steps.max) {
    kept.steps = before.steps;
  }
  const { limits } = info;
  if (limits !== undefined && (before.size !== null || before.sizeBase !== null)) {
    kept.size = before.size === null ? null : fitSizeInto(before.size, limits);
    kept.sizeLocked = before.sizeLocked;
    kept.sizeRatio = before.sizeRatio;
    kept.sizeBase = before.sizeBase;
    kept.sizeLong = before.sizeLong;
  }
  return kept;
}
