import { installer } from '../../../installer.ts';

/**
 * What a model's fit says: how it will run on this PC, by tier (`full`, `partial`, `none`; the tier `unknown` says nothing, so it
 * has no word). Sizes arrive written (`≈ 5,2GB`), by the formatters.
 */
export const fitWords = {
  /** What a fit mark says on hover and to a screen reader, by tier. */
  hint: {
    full: 'Влазить у VRAM',
    partial: 'Влазить у VRAM і RAM',
    none: 'Не влазить',
  },
  /** The one word beside a fit dot, by tier. */
  short: {
    full: 'Швидко',
    partial: 'Повільно',
    none: 'Не потягне',
  },
  /** The card's head: the label over what the files need. */
  needLabel: installer.folders.needs,
  /** What stays free on a memory's bar (`size` as `8,3GB`). */
  free: (size: string): string => `вільно ${size}`,
  /** The row of a model that does not fit: what is still missing (`size` as `6,5GB`) and the note of the RAM it counted. */
  lacks: (size: string): string => `Не вистачає ${size}`,
  lacksNote: 'навіть з половиною RAM',
  /** A file line's memory tag: what the file takes (`size` as `≈ 5,2GB`) and where it loads to, by tier. */
  takes: {
    full: (size: string): string => `Займе ${size} VRAM`,
    partial: (size: string): string => `Займе ${size} VRAM і RAM`,
    none: (size: string): string => `Займе ${size}`,
  },
};
