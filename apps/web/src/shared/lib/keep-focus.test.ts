import { afterEach, describe, expect, it } from 'vitest';

import { keepFocusOnPress } from './keep-focus.ts';

afterEach(() => {
  document.body.replaceChildren();
});

/** A holder (focusable by script) with a button and a paragraph in it, in the page. */
function dialog(): { holder: HTMLElement; button: HTMLElement; text: HTMLElement } {
  const holder = document.createElement('div');
  holder.tabIndex = -1;
  const button = document.createElement('button');
  const text = document.createElement('p');
  holder.append(button, text);
  document.body.append(holder);
  return { holder, button, text };
}

const press = (target: HTMLElement): MouseEvent => {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

describe('keepFocusOnPress', () => {
  it('keeps a press on a button from focusing it and puts the focus on the holder', () => {
    const { holder, button } = dialog();
    holder.addEventListener('mousedown', (event) => {
      keepFocusOnPress(event, holder);
    });
    const event = press(button);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(holder);
  });

  it('leaves a press on anything else alone', () => {
    const { holder, text } = dialog();
    holder.addEventListener('mousedown', (event) => {
      keepFocusOnPress(event, holder);
    });
    expect(press(text).defaultPrevented).toBe(false);
  });
});
