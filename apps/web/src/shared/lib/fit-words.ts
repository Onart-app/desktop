import { w } from '../i18n/index.ts';
import { approxSize } from './format.ts';

import type { FitTier } from '@onart/contracts';

const fit = () => w().web.shared.lib.fitWords;

/** The words of a fit tier for a mark's tooltip («Влазить у VRAM»), or undefined for `unknown` (nothing is said that is not known). */
export const fitHint = (tier: FitTier): string | undefined =>
  tier === 'unknown' ? undefined : fit().hint[tier];

/** What a catalog row says of a fit: the tooltip (`hint`) and the word beside the dot; nothing for `unknown`. */
export function fitWords(
  tier: FitTier,
  hint: string | undefined,
): { fitHint?: string; fitWord?: string } {
  const word = tier === 'unknown' ? undefined : fit().short[tier];
  return {
    ...(hint === undefined ? {} : { fitHint: hint }),
    ...(word === undefined ? {} : { fitWord: word }),
  };
}

/**
 * The tooltip of a file line's memory tag: what the file takes and where it will load to, «Займе ≈ 5,2GB VRAM» (the place by the tier: «VRAM»,
 * «VRAM і RAM», none for a tier that does not fit or is not known); undefined without `needMb`.
 */
export function fileNeedHint(tier: FitTier, needMb: number | undefined): string | undefined {
  return needMb === undefined
    ? undefined
    : fit().takes[tier === 'unknown' ? 'none' : tier](approxSize(needMb));
}
