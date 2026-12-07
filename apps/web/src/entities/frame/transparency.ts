/** What decides whether a picture can hold transparency: the frame's own flag (core sets it on every cutout). */
export interface TransparencyFacts {
  /** The frame says it has an alpha channel (a generated frame asked «Прозорий фон», an import that carries alpha, a cutout and what is made of one). */
  transparent?: boolean | undefined;
}

/**
 * Whether a picture can hold transparency: the one rule behind the checkerboard under a tile and under
 * the viewer's picture. Only what the frame itself says counts, never every frame, so a loading tile stays calm.
 */
export function canHoldTransparency(facts: TransparencyFacts): boolean {
  return facts.transparent === true;
}
