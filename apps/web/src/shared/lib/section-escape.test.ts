import { afterEach, describe, expect, it } from 'vitest';

import { hostOf } from '../../testing/dom-fixture.ts';
import { belongsTo, isFreeEscape } from './section-escape.ts';

const make = (html: string): HTMLElement => {
  const host = hostOf(html);
  document.body.append(host);
  return host;
};
afterEach(() => {
  document.body.replaceChildren();
});

describe('isFreeEscape', () => {
  it('is a plain Esc nobody has taken', () => {
    expect(isFreeEscape(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }))).toBe(
      true,
    );
    expect(isFreeEscape(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA' }))).toBe(false);
    const taken = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', cancelable: true });
    taken.preventDefault();
    expect(isFreeEscape(taken)).toBe(false);
  });
});

describe('belongsTo', () => {
  const page = (): {
    widget: HTMLElement;
    inside: HTMLElement;
    section: HTMLElement;
    beside: HTMLElement;
    box: HTMLElement;
  } => {
    const host = make(`
      <div role="dialog" id="box">
        <nav id="beside"><button>row</button></nav>
        <section id="section"><div id="widget"><p id="inside">text</p></div></section>
      </div>
      <div role="menu" id="menu"><button>item</button></div>`);
    const get = (id: string): HTMLElement => host.querySelector<HTMLElement>(`#${id}`) ?? host;
    return {
      widget: get('widget'),
      inside: get('inside'),
      section: get('section'),
      beside: get('beside'),
      box: get('box'),
    };
  };

  it('hears the widget, what holds it (the section, the window box, the body) and the document', () => {
    const { widget, inside, section, box } = page();
    expect(belongsTo(inside, widget)).toBe(true);
    expect(belongsTo(widget, widget)).toBe(true);
    expect(belongsTo(section, widget)).toBe(true);
    expect(belongsTo(box, widget)).toBe(true);
    expect(belongsTo(document.body, widget)).toBe(true);
    expect(belongsTo(document, widget)).toBe(true);
  });

  it('leaves what is beside the widget and the layers floating over it alone', () => {
    const { widget, beside } = page();
    expect(belongsTo(beside, widget)).toBe(false);
    expect(belongsTo(document.querySelector('#menu button'), widget)).toBe(false);
    expect(belongsTo(null, widget)).toBe(false);
    expect(belongsTo(widget, null)).toBe(false);
  });
});
