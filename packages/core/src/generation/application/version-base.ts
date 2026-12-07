import { AppError, cardIdOf, planSeeds } from '@onart/contracts';

import { assertActiveFrame } from '../../frames/index.ts';

import type { FrameRepository } from '../../frames/index.ts';
import type { IdGen } from '../../system/index.ts';
import type { CardId, FrameId, GenerationRequest } from '@onart/contracts';

/** The card an `asVersion` request adds to, or a request of several seeds fills, and what to tell the caller when it cannot. */
export interface VersionBase {
  /** The card every job of the request files its frame into; absent when the request makes cards of its own. */
  readonly cardId: CardId | undefined;
  /** Set when `cardId` is the card the request itself founded (`ResolvedJob.batch`), not a base's card. */
  readonly batch?: true;
  readonly warnings: readonly string[];
}

/** A request that makes cards of its own. */
const NO_VERSION: VersionBase = { cardId: undefined, warnings: [] };

/**
 * Judges the `asVersion` of a request before anything is stored: its base is the init image, else the first ref, and
 * must be a frame. An active frame of the request's project gives its card. A frame of another project comes in as an asset,
 * so the version is dropped with a warning and the request makes a card of its own. A request without `asVersion` is none of
 * its business.
 * @throws {AppError} `INVALID_INPUT` (`details.reason` `no-base`) for a request with no frame to be a version of, or for a base
 * that is not active (in the trash, deleted for good); `NOT_FOUND` for a base that does not exist.
 */
export const versionBaseOf = (
  frames: Pick<FrameRepository, 'findById'>,
  request: GenerationRequest,
): VersionBase => {
  if (request.asVersion !== true) {
    return NO_VERSION;
  }
  const ref = request.init ?? request.refs?.[0];
  if (ref?.startsWith('frm_') !== true) {
    throw new AppError(
      'INVALID_INPUT',
      'asVersion needs a base: a frame of the project as the init image or the first reference',
      { details: { reason: 'no-base' } },
    );
  }
  const base = frames.findById(ref as FrameId);
  if (base === undefined) {
    throw new AppError('NOT_FOUND', `No image ${ref} in this project`, { details: { ref } });
  }
  if (base.projectId !== request.projectId) {
    return {
      cardId: undefined,
      warnings: [
        `asVersion ignored: ${base.id} belongs to another project, so it comes in as a reference and the frame is a card of its own`,
      ],
    };
  }
  assertActiveFrame(base);
  return { cardId: cardIdOf(base), warnings: [] };
};

/** How many frames a request asks for: its given seeds, else its count. */
const seedCountOf = (request: GenerationRequest): number => {
  const plan = planSeeds(request.seeds);
  return plan.kind === 'given' ? plan.seeds.length : plan.count;
};

/**
 * The card a submit files its frames into: an `asVersion` request's base card (`versionBaseOf`); else, for a request of several
 * seeds, a new card the request founds, given here (`crd_…`) so every job knows it before a frame exists; else none, and each
 * frame is a card of its own. A request with a base is never a batch.
 * @throws {AppError} What `versionBaseOf` throws.
 */
export const requestCardOf = (
  deps: { frames: Pick<FrameRepository, 'findById'>; ids: IdGen },
  request: GenerationRequest,
): VersionBase => {
  const base = versionBaseOf(deps.frames, request);
  if (base.cardId !== undefined || seedCountOf(request) < 2) {
    return base;
  }
  return { ...base, cardId: deps.ids.next('card'), batch: true };
};
