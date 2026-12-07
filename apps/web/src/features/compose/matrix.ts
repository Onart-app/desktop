import {
  expandMatrix,
  MAX_ACT_FRAMES,
  matrixSize,
  SEED_LIMIT,
  sharedSeeds,
} from '@onart/contracts';

import { detailOnlyOf } from './detail-act.ts';
import { buildRequest, framesPerPrompt } from './request.ts';
import { w } from '../../shared/i18n/index.ts';

import type { useDraftStore } from './draft-store.ts';
import type { DraftSnapshot, RequestContext } from './request.ts';
import type { GenerationRequest } from '@onart/contracts';

/** A random 31-bit seed (as the studio draws them) for a matrix, which draws its seeds here so that every combination shares them. */
const drawSeed = (): number => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % SEED_LIMIT;

/** What one press of «Згенерувати» asks for: the prompts a `{a|b}` matrix gives (one without a group) and the frames in all. */
export interface ActSize {
  readonly prompts: number;
  readonly frames: number;
}

/**
 * The size of the act the panel would send now: the combinations of the prompt times the frames of each ({@link framesPerPrompt}: the count,
 * or one in an edit). A detail-only pass (`detailOnlyOf`) redraws with the frame's own prompt, so it is one frame in all. The count stays
 * the draft's own either way.
 */
export function actSize(draft: ReturnType<typeof useDraftStore>): ActSize {
  if (detailOnlyOf(draft) !== null) {
    return { prompts: 1, frames: 1 };
  }
  const prompts = matrixSize(draft.prompt.trim());
  return { prompts, frames: prompts * framesPerPrompt(draft) };
}

/** Whether the act is more frames than a request's own limit ({@link MAX_ACT_FRAMES}): the press asks once, with the count, before it sends. */
export const needsQuestion = (size: ActSize): boolean => size.frames > MAX_ACT_FRAMES;

/** The question of an act past {@link MAX_ACT_FRAMES}: the count said once. */
export const questionText = (frames: number): string =>
  w().web.features.compose.matrixQuestion(frames);

/**
 * The requests one press sends: the panel's request, or, when the prompt holds `{a|b}` groups, one per combination, all on
 * the same seeds (drawn here, as the studio would draw a different set for each request). `null` while there is no prompt, or a
 * combination would leave none (`{red|}` alone): nothing goes, rather than the half before the studio's refusal.
 * No ceiling on the combinations: the press's question with the count ({@link needsQuestion}) is the only guard.
 */
export function buildAct(
  draft: DraftSnapshot,
  context: RequestContext,
): GenerationRequest[] | null {
  const request = buildRequest(draft, context);
  if (request === null || matrixSize(request.prompt) === 1) {
    return request === null ? null : [request];
  }
  const prompts = expandMatrix(request.prompt, Number.POSITIVE_INFINITY);
  if (prompts.some((prompt) => prompt.trim() === '')) {
    return null;
  }
  const seeds = sharedSeeds(request.seeds, drawSeed);
  return prompts.map((prompt) => ({ ...request, prompt, seeds }));
}
