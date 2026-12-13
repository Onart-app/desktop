import { otherModelRequest, requestOfTurn } from '@onart/contracts';

import { hasParams, requestSourceOf } from '../../entities/frame/index.ts';
import { USER_AUTHOR } from './request.ts';
import { w } from '../../shared/i18n/index.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { RequestSource } from '../../entities/frame/index.ts';
import type {
  FrameId,
  GeneratedFrame,
  GenerationRequest,
  ModelInfo,
  Retargeted,
  StoredGenerationRequest,
} from '@onart/contracts';

// The reading of a frame's request is the frame entity's (the detail passes read it too); the compose acts keep their names for it.
export { requestSourceFrameOf, requestSourceOf } from '../../entities/frame/index.ts';
export type { RequestSource } from '../../entities/frame/index.ts';
export { requestOfTurn };

/** The toast of an action that finds no parameters to take: an imported picture, or a model with no plain generation mode. */
export const noParamsText = (): string => w().web.features.compose.noParams;

/**
 * The `generate.submit` request of «Згенерувати ще раз»: the request the frame came from, kept as it was (prompt,
 * model, mode, size, references, LoRAs), with `count` new random seeds (the panel's count; the studio draws them), into the frame's own
 * project and thread, as the user's. The panel does not change.
 */
export function rerunRequestOf(
  frame: Pick<GeneratedFrame, 'projectId' | 'threadId'>,
  stored: StoredGenerationRequest,
  count = 1,
): GenerationRequest {
  return {
    ...stored,
    projectId: frame.projectId,
    threadId: frame.threadId,
    author: USER_AUTHOR,
    seeds: { count },
  };
}

/**
 * The frame `id` and the request it is made again from (`requestSourceOf`), or undefined for a frame with no request (an imported
 * picture). The one lookup «Згенерувати ще раз» and «Той самий кадр на іншій моделі» start from.
 */
export async function requestSourceOfId(
  client: StudioClient,
  id: FrameId,
): Promise<{ frame: GeneratedFrame; source: RequestSource } | undefined> {
  const frame = await client.frames.get({ id });
  if (!hasParams(frame)) {
    return undefined;
  }
  const source = await requestSourceOf(client, frame);
  return source === undefined ? undefined : { frame, source };
}

/**
 * The `generate.submit` request of «Той самий кадр на іншій моделі»: the request `source` came from fitted to `target` (the frame's
 * seed, project and thread, `of` the frame; `retargetRequest` names what the model did not take), as the user's. The panel does not change.
 */
export function otherModelRequestOf(source: RequestSource, target: ModelInfo): Retargeted {
  const fitted = otherModelRequest(source.frame, source.request, target);
  return fitted.ok ? { ...fitted, request: { ...fitted.request, author: USER_AUTHOR } } : fitted;
}
