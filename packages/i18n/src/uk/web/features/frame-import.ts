import { plural } from '../shared/lib/plural.ts';

/** The Ukrainian words of `web/features/frame-import`. */
export const frameImport = {
  /** The toast of an import that added one frame. */
  frameAdded: 'Кадр додано',
  /** Several frames added (`n` the number). */
  framesAdded: (n: number): string => `Додано ${String(n)} ${plural.frame(n)}`,
  /** Every file was in the collection already. */
  alreadyInCollection: 'Уже є в колекції',
};
