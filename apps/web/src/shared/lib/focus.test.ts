import { afterEach, describe, expect, it } from 'vitest';

import {
  focusBack,
  focusIsReturned,
  focusZone,
  restoreFocus,
  TILE_STOP,
  trapTab,
} from './focus.ts';
import { setPage } from '../../testing/dom-fixture.ts';

afterEach(() => {
  setPage();
});

const page = (): { opener: HTMLElement; tile: HTMLElement } => {
  setPage(`
    <button id="opener">Opener</button>
    <div data-tile-key="a" tabindex="-1"></div>
    <div data-tile-key="b" tabindex="0" id="stop"></div>`);
  const opener = document.querySelector<HTMLElement>('#opener');
  const tile = document.querySelector<HTMLElement>('#stop');
  if (opener === null || tile === null) {
    throw new Error('page not built');
  }
  return { opener, tile };
};

describe('restoreFocus', () => {
  it('goes back to the opener while it is still on the page', () => {
    const { opener } = page();
    restoreFocus(opener);
    expect(document.activeElement).toBe(opener);
  });

  it("goes to the gallery's tab-stop tile when the opener is gone", () => {
    const { opener, tile } = page();
    opener.remove();
    restoreFocus(opener);
    expect(document.activeElement).toBe(tile);
    expect(tile.matches(TILE_STOP)).toBe(true);
  });

  it('treats the page itself, or no opener, as gone', () => {
    const { tile } = page();
    restoreFocus(document.body);
    expect(document.activeElement).toBe(tile);
    (document.activeElement as HTMLElement).blur();
    restoreFocus(null);
    expect(document.activeElement).toBe(tile);
  });

  it('does nothing when there is no tile either', () => {
    setPage('<p>empty</p>');
    restoreFocus(null);
    expect(document.activeElement).toBe(document.body);
  });
});

describe('restoreFocus with a fallback', () => {
  it('uses the fallback only when there is neither an opener nor a tile', () => {
    setPage('<button id="anchor">A</button>');
    const anchor = document.querySelector<HTMLElement>('#anchor');
    restoreFocus(null, anchor);
    expect(document.activeElement).toBe(anchor);
  });
});

describe('focusBack', () => {
  it('marks the focus as returned while the element receives it, and only then', () => {
    setPage('<button id="b">B</button>');
    const button = document.querySelector<HTMLElement>('#b');
    if (button === null) {
      throw new Error('page not built');
    }
    let during = false;
    button.addEventListener('focusin', () => {
      during = focusIsReturned(button);
    });
    focusBack(button);
    expect(during).toBe(true);
    expect(focusIsReturned(button)).toBe(false);
    button.blur();
    button.focus();
    expect(during).toBe(false);
  });
});

describe('trapTab', () => {
  const tab = (shiftKey = false): KeyboardEvent =>
    new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true, bubbles: true });

  const holder = (): {
    box: HTMLElement;
    first: HTMLElement;
    row: HTMLElement;
    last: HTMLElement;
  } => {
    setPage(`
      <div id="box" tabindex="-1">
        <button id="first">1</button>
        <div id="row" tabindex="-1">row</div>
        <button id="last">2</button>
        <button disabled>off</button>
      </div>`);
    const get = (id: string): HTMLElement => {
      const el = document.getElementById(id);
      if (el === null) {
        throw new Error(id);
      }
      return el;
    };
    return { box: get('box'), first: get('first'), row: get('row'), last: get('last') };
  };

  it('goes to the next control, round the end, and skips the disabled one', () => {
    const { box, first, last } = holder();
    first.focus();
    const event = tab();
    trapTab(event, box);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    trapTab(tab(), box);
    expect(document.activeElement).toBe(first);
  });

  it('goes back with Shift, round the start', () => {
    const { box, first, last } = holder();
    first.focus();
    trapTab(tab(true), box);
    expect(document.activeElement).toBe(last);
  });

  it('from the holder itself or a row that takes focus by script, goes to the nearest control after or before it', () => {
    const { box, row, first, last } = holder();
    box.focus();
    trapTab(tab(), box);
    expect(document.activeElement).toBe(first);
    row.focus();
    trapTab(tab(), box);
    expect(document.activeElement).toBe(last);
    row.focus();
    trapTab(tab(true), box);
    expect(document.activeElement).toBe(first);
  });

  it('passes over a control in an inert or hidden part, and keeps the focus on a holder with none', () => {
    const { box, first, last } = holder();
    last.setAttribute('inert', '');
    first.focus();
    trapTab(tab(), box);
    expect(document.activeElement).toBe(first);
    first.hidden = true;
    trapTab(tab(), box);
    expect(document.activeElement).toBe(box);
  });
});

describe('focusZone', () => {
  const zones = (): Element[] => {
    setPage(`
      <div id="a"><button id="a1">a</button></div>
      <div id="b" inert><button id="b1">b</button></div>
      <div id="c"><div data-tile-key="x" tabindex="-1"></div><div data-tile-key="y" tabindex="0" id="stop"></div><button id="c1">c</button></div>`);
    return ['a', 'b', 'c'].map((id) => document.getElementById(id) as Element);
  };

  it('walks the zones in order, passes over one that cannot take focus, and enters the gallery at its tile stop', () => {
    const list = zones();
    expect(focusZone(list, false)).toBe(true);
    expect(document.activeElement?.id).toBe('a1');
    focusZone(list, false);
    expect(document.activeElement?.id).toBe('stop');
    focusZone(list, false);
    expect(document.activeElement?.id).toBe('a1');
  });

  it('goes back, and starts from the last zone when focus is nowhere', () => {
    const list = zones();
    focusZone(list, true);
    expect(document.activeElement?.id).toBe('stop');
    focusZone(list, true);
    expect(document.activeElement?.id).toBe('a1');
  });
});

describe('the focus source', () => {
  it('marks the root after Tab and clears it on a pointer press, so a field shows its ring only for the keyboard', () => {
    const root = document.documentElement;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(root.hasAttribute('data-focus')).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
    expect(root.getAttribute('data-focus')).toBe('keys');
    window.dispatchEvent(new Event('pointerdown'));
    expect(root.hasAttribute('data-focus')).toBe(false);
  });
});
