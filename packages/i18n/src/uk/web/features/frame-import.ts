import { plural } from '../shared/lib/plural.ts';

/** The Ukrainian words of `web/features/frame-import`. */
export const frameImport = {
  /** The toast of an import that added one frame. */
  frameAdded: 'Кадр додано',
  /** Several frames added (`n` the number). */
  framesAdded: (n: number): string => `Додано ${String(n)} ${plural.frame(n)}`,
  /** Frames added and some files refused. */
  framesAddedRefused: (n: number, refused: number): string =>
    `Додано ${String(n)} ${plural.frame(n)}, ${String(refused)} відхилено`,
  /** Every file was in the collection already. */
  alreadyInCollection: 'Уже є в колекції',
  alreadyInCollectionRefused: (refused: number): string =>
    `Уже є в колекції, ${String(refused)} відхилено`,
};
