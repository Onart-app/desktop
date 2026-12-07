import { describe, expect, it } from 'vitest';

import { hostOf } from '../../testing/dom-fixture.ts';
import { keyIsForElse, keyIsInLayer, pasteGoesToRefs } from './key-target.ts';

const within = (html: string, selector: string): Element => {
  const host = hostOf(html);
  const found = host.querySelector(selector);
  if (found === null) {
    throw new Error(`nothing matches ${selector}`);
  }
  return found;
};

describe('keyIsForElse', () => {
  it('is true inside a field, a menu and a dialog, also from a child of one', () => {
    expect(keyIsForElse(within('<textarea></textarea>', 'textarea'))).toBe(true);
    expect(keyIsForElse(within('<input />', 'input'))).toBe(true);
    expect(keyIsForElse(within('<div role="menu"><button></button></div>', 'button'))).toBe(true);
    expect(keyIsForElse(within('<div role="dialog"><button></button></div>', 'button'))).toBe(true);
    expect(keyIsForElse(within('<div role="alertdialog"><button></button></div>', 'button'))).toBe(
      true,
    );
    expect(keyIsForElse(within('<div contenteditable="true"><b></b></div>', 'b'))).toBe(true);
  });

  it('lets a key through a dialog that asks for it, but not a field or a menu inside that dialog', () => {
    const html =
      '<div role="dialog" data-through><button></button><textarea></textarea><div role="menu"><i></i></div></div>';
    expect(keyIsForElse(within(html, 'button'), '[data-through]')).toBe(false);
    expect(keyIsForElse(within(html, 'button'))).toBe(true);
    expect(keyIsForElse(within(html, 'textarea'), '[data-through]')).toBe(true);
    expect(keyIsForElse(within(html, 'i'), '[data-through]')).toBe(true);
  });

  it('is false on the page itself, on a button and with no target', () => {
    expect(keyIsForElse(within('<div><button></button></div>', 'button'))).toBe(false);
    expect(keyIsForElse(document.body)).toBe(false);
    expect(keyIsForElse(null)).toBe(false);
  });
});

describe('keyIsInLayer', () => {
  it('is true inside a menu or a dialog, a field in one too, and false in a plain field or on the page', () => {
    expect(keyIsInLayer(within('<div role="menu"><button></button></div>', 'button'))).toBe(true);
    expect(keyIsInLayer(within('<div role="dialog"><input /></div>', 'input'))).toBe(true);
    expect(keyIsInLayer(within('<dialog><button></button></dialog>', 'button'))).toBe(true);
    expect(keyIsInLayer(within('<textarea></textarea>', 'textarea'))).toBe(false);
    expect(keyIsInLayer(document.body)).toBe(false);
    expect(keyIsInLayer(null)).toBe(false);
  });
});

describe('pasteGoesToRefs', () => {
  const body = document.body;
  const prompt = within('<div data-prompt-field><textarea></textarea></div>', 'textarea');
  const search = within('<input />', 'input');
  const facts = { pictures: 1, hasText: false, overZone: false, target: body };

  it('is the zone with the pointer over it, and the gallery otherwise', () => {
    expect(pasteGoesToRefs({ ...facts, overZone: true })).toBe(true);
    expect(pasteGoesToRefs(facts)).toBe(false);
  });

  it('takes a picture-only clipboard out of the prompt field, never one with text', () => {
    expect(pasteGoesToRefs({ ...facts, target: prompt })).toBe(true);
    expect(pasteGoesToRefs({ ...facts, target: prompt, hasText: true })).toBe(false);
    expect(pasteGoesToRefs({ ...facts, target: prompt, hasText: true, overZone: true })).toBe(
      false,
    );
  });

  it('leaves another field, a menu and a dialog their own paste, and a clipboard with no picture alone', () => {
    expect(pasteGoesToRefs({ ...facts, target: search, overZone: true })).toBe(false);
    const inDialog = within('<div role="dialog"><textarea></textarea></div>', 'textarea');
    expect(pasteGoesToRefs({ ...facts, target: inDialog, overZone: true })).toBe(false);
    expect(pasteGoesToRefs({ ...facts, pictures: 0, overZone: true })).toBe(false);
  });
});
