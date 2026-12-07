/** Puts a page of plain HTML in the document's body (an empty one clears it): the fixture of a test of a DOM helper. */
export function setPage(html = ''): void {
  document.body.innerHTML = html;
}

/** A detached element holding plain HTML: the fixture of a test that asks about one element of it. */
export function hostOf(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host;
}
