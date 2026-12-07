import { AppError } from '@onart/contracts';

import type { FrameRepository } from '../../frames/index.ts';
import type { GenerationRequest } from '@onart/contracts';

/**
 * Refuses a request whose `derivedFrom` is not an active frame of the request's project: the new frame would name a parent it cannot
 * sit beside.
 * @throws {AppError} `NOT_FOUND` for an unknown frame; `INVALID_INPUT` (`details.reason` `derived-from`) for one of another project
 * or one that is not active.
 */
export const refuseDerivedFrom = (
  frames: Pick<FrameRepository, 'findById'>,
  request: Pick<GenerationRequest, 'derivedFrom' | 'projectId'>,
): void => {
  if (request.derivedFrom === undefined) {
    return;
  }
  const frame = frames.findById(request.derivedFrom);
  if (frame === undefined) {
    throw new AppError('NOT_FOUND', `No frame ${request.derivedFrom}`, {
      details: { id: request.derivedFrom },
    });
  }
  if (frame.projectId !== request.projectId || frame.status !== 'active') {
    throw new AppError(
      'INVALID_INPUT',
      `Frame ${frame.id} is not an active frame of the request's project: nothing derives from it`,
      { details: { reason: 'derived-from', id: frame.id } },
    );
  }
};
