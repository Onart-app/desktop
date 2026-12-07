import { describe, expect, it } from 'vitest';

import { revealStep } from './reveal-frame.ts';

import type { RevealState } from './reveal-frame.ts';

const state = (change: Partial<RevealState> = {}): RevealState => ({
  inProject: true,
  found: false,
  loading: false,
  failed: false,
  hasNext: false,
  narrowed: false,
  ...change,
});

describe('bringing a frame of a project into view', () => {
  it('waits while another project is on screen, even when the view it came from holds the frame', () => {
    expect(revealStep(state({ inProject: false, found: true }))).toBe('wait');
  });

  it('shows the frame as soon as the flow has it', () => {
    expect(revealStep(state({ found: true, hasNext: true, loading: true }))).toBe('show');
  });

  it('waits for a page on its way, then pages on until the frame comes', () => {
    expect(revealStep(state({ loading: true, hasNext: true }))).toBe('wait');
    expect(revealStep(state({ hasNext: true }))).toBe('fetch');
  });

  it('widens a vote or author filter once every page is in and the frame is not there', () => {
    expect(revealStep(state({ narrowed: true }))).toBe('relax');
    expect(revealStep(state({ narrowed: true, hasNext: true }))).toBe('fetch');
  });

  it('gives up when the frame is not in the project at all, or a page failed to come', () => {
    expect(revealStep(state())).toBe('give-up');
    expect(revealStep(state({ failed: true, hasNext: true, narrowed: true }))).toBe('give-up');
  });
});
