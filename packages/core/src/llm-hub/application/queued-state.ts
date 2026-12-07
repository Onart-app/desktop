import type { HubFileRef } from './installed-view.ts';
import type { HubDownloads } from '../../hub/index.ts';
import type { HubFileState } from '@onart/contracts';

type Queued = Extract<HubFileState, { state: 'queued' | 'downloading' }>;

/**
 * Where a quant stands in the download queue: `queued` or `downloading` while any of its parts is in it, else `undefined`. A split
 * quant is one file to the user, so its progress adds up its parts: a part that is not in the queue counts as landed.
 */
export function queuedStateOf(
  downloads: HubDownloads | undefined,
  repo: string,
  file: HubFileRef,
): Queued | undefined {
  const parts = file.parts ?? [file];
  const states = parts.map((part) => ({
    bytes: part.bytes,
    state: downloads?.stateOf(repo, part.path),
  }));
  const inQueue = states.filter(({ state }) => state !== undefined);
  if (inQueue.length === 0) {
    return undefined;
  }
  if (parts.length === 1) {
    return inQueue[0]?.state;
  }
  if (inQueue.length === parts.length && inQueue.every(({ state }) => state?.state === 'queued')) {
    return { state: 'queued' };
  }
  const received = states.reduce(
    (sum, { bytes, state }) =>
      sum + (state === undefined ? bytes : state.state === 'downloading' ? state.received : 0),
    0,
  );
  return {
    state: 'downloading',
    received,
    total: file.bytes,
    percent: Math.floor((received / file.bytes) * 100),
  };
}
