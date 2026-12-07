import { MAX_FRAMES_PER_CALL } from '@onart/contracts';

/** `ids` in calls of the most frames one studio call takes (`MAX_FRAMES_PER_CALL`); a longer selection is sent in several. */
export function chunks<T>(ids: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let at = 0; at < ids.length; at += MAX_FRAMES_PER_CALL) {
    out.push(ids.slice(at, at + MAX_FRAMES_PER_CALL));
  }
  return out;
}
