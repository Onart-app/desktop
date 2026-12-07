/**
 * Whether the text of `el` is wider than its place and shows «…»: only then a tooltip with the whole text has anything to add.
 * Measured from the layout, so call it after the element has rendered; `null` (not mounted yet) is not cut.
 */
export function isCut(el: Element | null | undefined): boolean {
  return el !== null && el !== undefined && el.scrollWidth > el.clientWidth;
}
