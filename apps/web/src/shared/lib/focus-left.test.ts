import { afterEach, describe, expect, it, vi } from 'vitest';

import { setPage } from '../../testing/dom-fixture.ts';
import { focusLeft } from './focus-left.ts';

afterEach(() => {
  vi.restoreAllMocks();
  setPage();
});

/** The element of the page with this id. */
function need(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`no #${id}`);
  }
  return found;
}

/** What `focusLeft` answers inside the listener of `row` for a `focusout` that goes to `next` (the event has no current target once dispatched). */
function focusOut(row: HTMLElement, next: Element | null): boolean {
  const answers: boolean[] = [];
  row.addEventListener('focusout', (event) => answers.push(focusLeft(event)));
  row.dispatchEvent(new FocusEvent('focusout', { relatedTarget: next, bubbles: true }));
  const [answer] = answers;
  if (answer === undefined) {
    throw new Error('no focusout');
  }
  return answer;
}

describe('focusLeft', () => {
  it('is true when focus goes outside the row', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    setPage('<div id="row"><input /></div><button id="out"></button>');
    expect(focusOut(need('row'), need('out'))).toBe(true);
    expect(focusLeft()).toBe(true);
  });

  it('is false while focus moves to a control inside the row', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    setPage('<div id="row"><input /><button id="in"></button></div>');
    expect(focusOut(need('row'), need('in'))).toBe(false);
  });

  it('is false while the window has lost focus', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    setPage('<div id="row"></div>');
    expect(focusOut(need('row'), null)).toBe(false);
    expect(focusLeft()).toBe(false);
  });
});
