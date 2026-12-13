import { frameAspect, requestOfTurn } from '@onart/contracts';

import { isNotFound } from '../../shared/api/index.ts';
import { hasParams, isProcedureMode } from './params.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { Frame, FrameId, GeneratedFrame, StoredGenerationRequest } from '@onart/contracts';

/** Parents followed at most, so a cycle in a damaged index ends the walk. */
const MAX_CHAIN = 16;

/** The frame a procedure frame's parent id names, or undefined when its record is gone. A purged parent keeps its record (and its turn). */
async function parentOf(client: StudioClient, id: FrameId): Promise<Frame | undefined> {
  try {
    return await client.frames.get({ id });
  } catch (error) {
    if (isNotFound(error)) {
      return undefined;
    }
    throw error;
  }
}

/**
 * The frame whose parameters a frame takes: the frame itself when it was generated without a procedure, else the first
 * generated, non-procedure frame up its `parentId` chain (a cut-out, a 2048 of a cut-out), a purged one included. When the chain
 * breaks (an ancestor's record is gone, an imported picture, the root, a cycle) the frame stands for itself: a procedure frame
 * copies its original's prompt, seed, model and steps, so it is never locked. Undefined only for an imported frame. A failure
 * other than «not found» is thrown.
 */
export async function requestSourceFrameOf(
  client: StudioClient,
  frame: Frame,
): Promise<GeneratedFrame | undefined> {
  if (!hasParams(frame)) {
    return undefined;
  }
  let at: Frame | undefined = frame;
  for (let step = 0; step < MAX_CHAIN && at !== undefined; step += 1) {
    if (!hasParams(at)) {
      break;
    }
    if (!isProcedureMode(at.mode)) {
      return at;
    }
    at = at.parentId === null ? undefined : await parentOf(client, at.parentId);
  }
  return frame;
}

/**
 * The request a generated frame came from, as its turn stored it (frame → thread → turn), or undefined when the turn is not a
 * generation (a procedure's turn) or is gone. The request holds what the sidecar does not: the size as it was asked for and the
 * references' ids. For a frame a procedure made, use {@link requestSourceOf}.
 */
async function storedRequestOf(
  client: StudioClient,
  frame: GeneratedFrame,
): Promise<StoredGenerationRequest | undefined> {
  const { turns } = await client.threads.get({ id: frame.threadId });
  return requestOfTurn(turns, frame);
}

/** The request a frame's own record gives when no stored one is left: the references (hashes there) and the exact size are lost, `mode` is the frame's own (a procedure's when it is one). */
function ownRequestOf(frame: GeneratedFrame): StoredGenerationRequest {
  return {
    projectId: frame.projectId,
    threadId: frame.threadId,
    model: frame.model,
    mode: frame.mode,
    prompt: frame.prompt,
    ...(frame.style === undefined ? {} : { style: frame.style }),
    ...(frame.negative === '' ? {} : { negative: frame.negative }),
    profile: frame.profile,
    aspect: frameAspect(frame),
    ...(frame.transparent ? { transparent: true } : {}),
    loras: frame.loras.map(({ name, strength }) => ({ name, strength })),
  };
}

/** The frame a request comes from and that request. */
export interface RequestSource {
  frame: GeneratedFrame;
  request: StoredGenerationRequest;
  /** The request was rebuilt from the frame's own record (no generation turn is left): its `mode` is not one to generate with. */
  own: boolean;
}

/**
 * The request a frame is made again from, with the frame it belongs to: `requestSourceFrameOf`'s frame and its stored
 * request, or, when that turn is gone or no generation, the request its own record gives (`own`). Undefined only for an imported
 * frame: every reader of a request goes through here, so a cut-out acts as the picture it was cut from.
 */
export async function requestSourceOf(
  client: StudioClient,
  frame: Frame,
): Promise<RequestSource | undefined> {
  const source = await requestSourceFrameOf(client, frame);
  if (source === undefined) {
    return undefined;
  }
  const request = await storedRequestOf(client, source);
  return request === undefined
    ? { frame: source, request: ownRequestOf(source), own: true }
    : { frame: source, request, own: false };
}
