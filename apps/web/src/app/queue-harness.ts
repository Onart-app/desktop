import { need } from './gallery-harness.ts';

/** The status line's button that opens the popover. */
export const triggerOf = (root: ParentNode): HTMLElement =>
  need(root, '[data-testid="queue-trigger"]');

/** The popover's content in the body (it floats there), or null while closed. */
export const popoverOf = (): HTMLElement | null =>
  document.body.querySelector<HTMLElement>('[data-testid="queue-popover"]');

/** The rows of the popover, in order, as `[scope, the CLI mark's author (empty for the user), prompt, count, state]`. */
export function rowsOf(): string[][] {
  return [...document.body.querySelectorAll('[data-queue-row]')].map((row) => [
    row.getAttribute('data-scope') ?? '',
    row.querySelector('.c-queue-row__who')?.getAttribute('aria-label') ?? '',
    ...rowCells(row, ' '),
  ]);
}

/** A queue row's prompt, the parts of its count joined by `joiner`, and its state. */
function rowCells(row: Element, joiner: string): string[] {
  return [
    row.querySelector('.c-queue-row__prompt')?.textContent.trim() ?? '',
    [...row.querySelectorAll('.c-queue-row__count > span')]
      .map((part) => part.textContent.trim())
      .join(joiner),
    row.querySelector('.c-queue-row__state')?.textContent.trim() ?? '',
  ];
}

/** A key press on whatever has focus (so it bubbles through the popover), or on the body. */
export function pressKey(key: string, init: KeyboardEventInit = {}): void {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true, ...init }),
  );
}
