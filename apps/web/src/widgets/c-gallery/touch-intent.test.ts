import { describe, expect, it } from 'vitest';

import { touchIntent } from './touch-intent.ts';

describe('touchIntent', () => {
  it('opens on a tap and selects alone on a long press while no finger is selecting', () => {
    expect(touchIntent('tap', { selecting: false, here: false })).toBe('open');
    expect(touchIntent('tap', { selecting: false, here: true })).toBe('open');
    expect(touchIntent('long-press', { selecting: false, here: false })).toBe('select');
  });

  it('adds or removes on a tap while selecting', () => {
    expect(touchIntent('tap', { selecting: true, here: false })).toBe('toggle');
    expect(touchIntent('tap', { selecting: true, here: true })).toBe('toggle');
  });

  it('adds on a long press while selecting, and leaves a selected frame alone', () => {
    expect(touchIntent('long-press', { selecting: true, here: false })).toBe('toggle');
    expect(touchIntent('long-press', { selecting: true, here: true })).toBe('none');
  });
});
