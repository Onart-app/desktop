import { cachedFrame } from './cache.ts';

import type { StudioQueries } from '../../shared/api/index.ts';
import type { Frame, FrameId } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/** How much of a prompt a history row's tooltip shows. */
const DETAIL_MAX = 80;

/** The head of `prompt` for a history row's tooltip, or undefined for an empty one. */
export function promptHead(prompt: string): string | undefined {
  const text = prompt.trim();
  if (text === '') {
    return undefined;
  }
  return text.length > DETAIL_MAX ? `${text.slice(0, DETAIL_MAX)}…` : text;
}

/** What a history row about `frame` says: the head of its prompt; none for a picture of his own. */
export function frameHead(frame: Frame | undefined): string | undefined {
  return frame === undefined || frame.origin === 'imported' ? undefined : promptHead(frame.prompt);
}

/**
 * What a history row about frames says it was about: the head of the first frame's prompt, as the cached gallery lists hold the
 * frame, and «+N» for the others. Undefined for a picture of his own or a frame no list holds. Read it before the act moves the frames out
 * of the lists (a trash). The history drops it in the anonymous session.
 */
export function framesDetail(
  queryClient: QueryClient,
  orpc: StudioQueries,
  ids: readonly FrameId[],
): string | undefined {
  const head = frameHead(ids[0] === undefined ? undefined : cachedFrame(queryClient, orpc, ids[0]));
  if (head === undefined) {
    return undefined;
  }
  return ids.length > 1 ? `${head} · +${String(ids.length - 1)}` : head;
}
