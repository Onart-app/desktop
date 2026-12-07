/** One picture of the viewer. */
export interface ViewerImage {
  /** The original (the PC) or the 1600 px preview (the phone): the caller chooses. */
  src: string;
  /** Shown at once, until `src` has decoded: a card tile's `currentSrc`. Its size is the viewer's first guess of the picture's. */
  standIn?: string | undefined;
  /** The input of a before-and-after pair whose result is `src`: the PC form compares the two (the curtain or side by side); the phone form shows `src` alone. */
  before?: string | undefined;
  /** The picture's name for a screen reader; the viewer's title when missing. */
  label?: string | undefined;
}
