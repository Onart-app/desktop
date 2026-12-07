import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { useKeysUsed } from '../../shared/lib/index.ts';
import { galleryKey, pendingKeyOf } from './keys.ts';

import type { GalleryKeyEvent } from './keys.ts';

const press = (code: string, mods: Partial<GalleryKeyEvent> = {}): GalleryKeyEvent => ({
  code,
  key: code,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe('galleryKey', () => {
  it('resizes the rows with + and − on either keyboard block, and only without modifiers', () => {
    expect(galleryKey(press('Equal'), false)).toEqual({ kind: 'rows', direction: 1 });
    expect(galleryKey(press('NumpadAdd'), false)).toEqual({ kind: 'rows', direction: 1 });
    expect(galleryKey(press('Minus'), false)).toEqual({ kind: 'rows', direction: -1 });
    expect(galleryKey(press('NumpadSubtract'), false)).toEqual({ kind: 'rows', direction: -1 });
    expect(galleryKey(press('Minus', { ctrlKey: true }), false)).toBeNull();
  });

  it('ignores a held key for frame actions but keeps the arrows repeating', () => {
    expect(galleryKey(press('KeyD', { repeat: true }), false)).toBeNull();
    expect(galleryKey(press('KeyD'), false)).toEqual({ kind: 'action', action: 'detail' });
    expect(galleryKey(press('ArrowLeft', { repeat: true }), false)).toEqual({
      kind: 'move',
      direction: 'left',
      extend: false,
    });
  });

  it('clears the selection on Esc only while there is one', () => {
    expect(galleryKey(press('Escape'), true)).toEqual({ kind: 'clear' });
    expect(galleryKey(press('Escape'), false)).toBeNull();
    expect(galleryKey(press('Escape', { shiftKey: true }), true)).toBeNull();
    expect(galleryKey(press('Escape', { ctrlKey: true }), true)).toBeNull();
  });

  it('moves with the arrows, also with Shift, never with Ctrl or Alt', () => {
    expect(galleryKey(press('ArrowLeft'), false)).toEqual({
      kind: 'move',
      direction: 'left',
      extend: false,
    });
    expect(galleryKey(press('ArrowDown', { shiftKey: true }), false)).toEqual({
      kind: 'move',
      direction: 'down',
      extend: true,
    });
    expect(galleryKey(press('ArrowUp', { ctrlKey: true }), false)).toBeNull();
    expect(galleryKey(press('ArrowRight', { altKey: true }), false)).toBeNull();
  });

  it('hands every other chord to the frame actions, or to nobody', () => {
    expect(galleryKey(press('KeyP'), false)).toEqual({ kind: 'action', action: 'like' });
    expect(galleryKey(press('KeyO'), false)).toEqual({ kind: 'action', action: 'dislike' });
    expect(galleryKey(press('KeyA', { ctrlKey: true }), false)).toEqual({
      kind: 'action',
      action: 'select-all',
    });
    expect(galleryKey(press('KeyZ'), false)).toBeNull();
  });
});

describe('the keys window’s marks', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('marks Esc only when it clears a selection, and a frame action only when it names one', () => {
    galleryKey(press('Escape'), false);
    galleryKey(press('KeyZ'), false);
    expect([...useKeysUsed().value]).toEqual([]);

    galleryKey(press('Escape'), true);
    galleryKey(press('KeyP'), false);
    expect([...useKeysUsed().value].toSorted()).toEqual(['frame.like', 'gallery.clear']);
  });
});

describe('pendingKeyOf', () => {
  it('takes off the job on Del and the whole turn on Shift+Del', () => {
    expect(pendingKeyOf(press('Delete'))).toBe('job');
    expect(pendingKeyOf(press('Delete', { shiftKey: true }))).toBe('turn');
  });

  it('ignores Ctrl, Alt, a held key and every other key', () => {
    expect(pendingKeyOf(press('Delete', { ctrlKey: true }))).toBeNull();
    expect(pendingKeyOf(press('Delete', { altKey: true }))).toBeNull();
    expect(pendingKeyOf(press('Delete', { repeat: true }))).toBeNull();
    expect(pendingKeyOf(press('Backspace'))).toBeNull();
  });
});
