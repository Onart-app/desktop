/** The elements a role is implied by when none is written: a link is an `<a href>`, a button a `<button>`. */
const IMPLIED: Readonly<Record<'button' | 'link', string>> = {
  button: 'button, [role="button"]',
  link: 'a[href], [role="link"]',
};

/**
 * The element of `root` with the accessible `role` and `name` (its text), whatever tag draws it: a test of a control reads it the way a
 * reader of the screen does, so a button that becomes a link keeps its test. `null` when nothing in `root` is that.
 */
export function byRole(
  root: ParentNode,
  role: 'button' | 'link',
  name: string,
): HTMLElement | null {
  const found = [...root.querySelectorAll<HTMLElement>(IMPLIED[role])].find(
    (element) => element.textContent.trim() === name,
  );
  return found ?? null;
}
