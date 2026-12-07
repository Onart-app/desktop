import { AssetIdSchema, initModeOf } from '@onart/contracts';

import { refineModeOf, refineProfileOf } from '../../entities/frame/index.ts';
import { assetRef, frameRef } from './draft-logic.ts';
import { fillEdits } from './fill-values.ts';
import { takesReferences } from './mode.ts';

import type { FrameParamsValues } from './apply-params.ts';
import type { Composer } from './composer.ts';
import type { DraftRef } from './draft-logic.ts';
import type { useDraftStore } from './draft-store.ts';
import type { FrameId, ModelInfo, UiFill } from '@onart/contracts';

type Draft = ReturnType<typeof useDraftStore>;

/** The reference chip of a frame or an uploaded picture. */
const refOf = (id: string): DraftRef =>
  AssetIdSchema.safeParse(id).success ? assetRef(AssetIdSchema.parse(id)) : frameRef(id as FrameId);

/** Moves the panel to the model the fill names (after the parameters of a frame it takes); the reason it cannot, or null. */
function moveToModel(
  composer: Composer,
  draft: Draft,
  fill: UiFill,
  taken: FrameParamsValues | undefined,
): string | null {
  const models = composer.models.value ?? [];
  const target = models.find((one) => one.id === fill.model);
  if (fill.model !== undefined && target === undefined) {
    return `no model ${fill.model}; known: ${models.map((one) => one.id).join(', ')}`;
  }
  if (taken !== undefined) {
    draft.assign(taken.values);
  }
  if (target !== undefined) {
    composer.selectModel(target.id);
  }
  return null;
}

/** Moves the panel to the profile named by its key or label; the reason it cannot, or null. */
function moveToProfile(composer: Composer, draft: Draft, key: string | undefined): string | null {
  const info = composer.info.value;
  if (key === undefined || info === undefined) {
    return null;
  }
  const target = composer.choices.value.find(
    (one) => one.key === key || one.label.toLowerCase() === key.toLowerCase(),
  );
  if (target === undefined) {
    return `no profile ${key} for ${info.id}; known: ${composer.choices.value.map((one) => one.key).join(', ')}`;
  }
  draft.applyProfile(target, info);
  return null;
}

/** The references and base a fill names, replacing the panel's; the reason it cannot, or null. */
function moveRefs(draft: Draft, fill: UiFill, info: ModelInfo): string | null {
  const base = fill.init ?? fill.refine;
  if (fill.refs === undefined && base === undefined) {
    return null;
  }
  if (!takesReferences(info)) {
    return `${info.id} takes no references`;
  }
  draft.removeRefs(draft.refs.map((ref) => ref.id));
  if (fill.refine === undefined && fill.refs !== undefined) {
    draft.addRefs(fill.refs.map(refOf));
  }
  if (base !== undefined) {
    draft.addRefs([refOf(base)], true);
    // an init or a refine starts the frame from the picture: the panel's «Стартове зображення» row, where the model has a mode for it
    draft.startImage = initModeOf(info.modes) !== undefined;
  }
  return null;
}

/** Where the fill puts the panel before its plain fields: the model, the profile (a refine's detail profile) and the references. */
function moveTo(
  composer: Composer,
  draft: Draft,
  fill: UiFill,
  taken: FrameParamsValues | undefined,
): string | null {
  const failure = moveToModel(composer, draft, fill, taken);
  const info = composer.info.value;
  if (failure !== null || info === undefined) {
    return failure ?? 'the panel has no model yet';
  }
  if (fill.refine !== undefined && refineModeOf(info) === null) {
    return `${info.id} cannot refine`;
  }
  const profile = fill.profile ?? (fill.refine === undefined ? undefined : refineProfileOf(info));
  return moveToProfile(composer, draft, profile) ?? moveRefs(draft, fill, info);
}

/** The negative prompt and the plain fields of a fill, written into the draft; the reason they cannot be, or null. */
function settleFields(composer: Composer, draft: Draft, fill: UiFill): string | null {
  const info = composer.info.value;
  if (info === undefined) {
    return 'the panel has no model yet';
  }
  if (fill.negative !== undefined) {
    if (fill.negative.trim() !== '' && !info.supports.negative) {
      return `${info.id} takes no negative prompt`;
    }
    draft.negative = fill.negative;
    // an empty negative leaves the section as it was, open and empty as his own emptied field does; closing it would bring the model's built-in one back
    if (fill.negative.trim() !== '') {
      composer.setNegative(true);
    }
  }
  const edits = fillEdits(fill, {
    info,
    longSide: composer.choice.value?.base.longSide ?? 0,
    size: draft.sizeState(),
    params: draft.params,
  });
  if ('refused' in edits) {
    return edits.refused;
  }
  draft.assign({ ...edits.values, ...(fill.prompt === undefined ? {} : { prompt: fill.prompt }) });
  return null;
}

/**
 * Writes the fill into the draft through the panel's doors: the composer's model and profile switch, the draft's references and
 * negative, the size math. The reason it cannot, or null. The caller runs it under `quiet` and puts the panel back on a refusal.
 */
export function writeFill(
  composer: Composer,
  draft: Draft,
  fill: UiFill,
  taken: FrameParamsValues | undefined,
): string | null {
  return moveTo(composer, draft, fill, taken) ?? settleFields(composer, draft, fill);
}
