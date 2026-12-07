import type { Ground } from '@onart/contracts';

/** What «Вибілити фон» reads of a frame: its ground (`white`, `other`) or that a whiten made it (`whitened`: its ground is white already). */
export type WhiteFact = Ground | 'whitened';

/** The facts of a frame the white fact is read from: the mode that made it and the ground it was filed with. */
export interface WhiteFacts {
  mode?: string | undefined;
  ground?: Ground | undefined;
}

/**
 * The white fact of a frame: `whitened` for the child of a whiten, else the ground read when the frame was filed; `undefined` for a frame
 * filed before the ground was kept (the studio reads it on the first press and refuses when nothing would change).
 */
export function whiteFactOf(facts: WhiteFacts): WhiteFact | undefined {
  return facts.mode === 'whiten' ? 'whitened' : facts.ground;
}
