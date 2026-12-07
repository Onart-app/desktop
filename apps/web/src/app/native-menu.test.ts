import { afterEach, describe, expect, it } from 'vitest';

import { blockNativeMenu } from './native-menu.ts';
import { runTextAction, textMenu, textMenuEntries } from './text-menu.ts';

const rightClick = (target: HTMLElement, pointerType = 'mouse'): MouseEvent => {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 30,
    clientY: 40,
  });
  Object.defineProperty(event, 'target', { value: target });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  blockNativeMenu(event);
  return event;
};

afterEach(() => {
  textMenu.open = false;
  textMenu.field = null;
});

describe('blockNativeMenu', () => {
  it('stops the browser menu everywhere and opens ours on a text field', () => {
    expect(rightClick(document.createElement('div')).defaultPrevented).toBe(true);
    expect(textMenu.open).toBe(false);
    const area = document.createElement('textarea');
    expect(rightClick(area).defaultPrevented).toBe(true);
    expect(textMenu).toMatchObject({ open: true, field: area, point: { x: 30, y: 40 } });
    const box = document.createElement('input');
    box.type = 'checkbox';
    textMenu.open = false;
    rightClick(box);
    expect(textMenu.open).toBe(false);
  });

  it('leaves a touch to the system: a phone edits text with its own selection menu', () => {
    expect(rightClick(document.createElement('textarea'), 'touch').defaultPrevented).toBe(false);
    expect(textMenu.open).toBe(false);
  });
});

describe('textMenuEntries', () => {
  const field = (value: string, readOnly = false): HTMLTextAreaElement => {
    const area = document.createElement('textarea');
    area.value = value;
    area.readOnly = readOnly;
    return area;
  };
  const values = (entries: ReturnType<typeof textMenuEntries>) =>
    entries.map((entry) => (typeof entry === 'object' && 'value' in entry ? entry.value : entry));

  it('offers cut and copy only with a selection, and no cut or paste in a read-only field', () => {
    expect(values(textMenuEntries(field('cat'), 0, 3))).toEqual([
      'cut',
      'copy',
      'paste',
      'select-all',
    ]);
    expect(values(textMenuEntries(field('cat'), 1, 1))).toEqual(['paste', 'select-all']);
    expect(values(textMenuEntries(field('cat', true), 0, 3))).toEqual(['copy', 'select-all']);
  });
});

describe('runTextAction', () => {
  it('copies, cuts and pastes through the clipboard on the selection the menu opened on', async () => {
    let clip = '';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          clip = text;
          return Promise.resolve();
        },
        readText: () => Promise.resolve(clip),
      },
    });
    const area = document.createElement('textarea');
    document.body.append(area);
    area.value = 'fox in snow';
    const typed: string[] = [];
    area.addEventListener('input', () => typed.push(area.value));

    await runTextAction(area, 'copy', 0, 3);
    expect(clip).toBe('fox');
    await runTextAction(area, 'cut', 3, 11);
    expect(clip).toBe(' in snow');
    expect(area.value).toBe('fox');
    await runTextAction(area, 'paste', 3, 3);
    expect(area.value).toBe('fox in snow');
    expect(typed).toEqual(['fox', 'fox in snow']);
    await runTextAction(area, 'select-all', 0, 0);
    expect([area.selectionStart, area.selectionEnd]).toEqual([0, 11]);
    area.remove();
  });
});
