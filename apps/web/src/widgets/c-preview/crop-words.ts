/** A size the crop tool says: «896 × 1088px», the unit Latin and tight to the number. */
export function pxPair(size: { readonly width: number; readonly height: number }): string {
  return `${String(size.width)} × ${String(size.height)}px`;
}
