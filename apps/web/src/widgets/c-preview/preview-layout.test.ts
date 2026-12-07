import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadFullArea, saveFullArea } from './preview-layout.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('the remembered «На всю область»', () => {
  it('is the normal view until it was chosen', () => {
    expect(loadFullArea()).toBe(false);
  });

  it('remembers a choice as {"full":…} under onart.preview', () => {
    saveFullArea(true);
    expect(localStorage.getItem('onart.preview')).toBe('{"full":true}');
    expect(loadFullArea()).toBe(true);
    saveFullArea(false);
    expect(loadFullArea()).toBe(false);
  });

  it('reads anything else as the normal view', () => {
    for (const junk of ['nope', '{"full":"yes"}', '[]', 'null', '{}', '42']) {
      localStorage.setItem('onart.preview', junk);
      expect(loadFullArea(), junk).toBe(false);
    }
  });

  it('survives a storage that throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(loadFullArea()).toBe(false);
    expect(() => {
      saveFullArea(true);
    }).not.toThrow();
  });
});
