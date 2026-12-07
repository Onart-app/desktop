import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import {
  authorLit,
  authorSegmentHint,
  pressAuthorSegment,
  pressedAuthorRun,
} from './author-view.ts';

import type { AuthorSegment } from './author-view.ts';
import type { AuthorFilter } from './view-store.ts';

describe('pressAuthorSegment', () => {
  it.each<[AuthorFilter, AuthorSegment, AuthorFilter]>([
    ['all', 'agent', 'user'],
    ['all', 'user', 'agent'],
    ['agent', 'user', 'all'],
    ['user', 'agent', 'all'],
    ['agent', 'agent', 'agent'],
    ['user', 'user', 'user'],
  ])('%s, a press on %s → %s', (from, segment, to) => {
    expect(pressAuthorSegment(from, segment)).toBe(to);
  });
});

describe('authorLit and pressedAuthorRun', () => {
  it('lights both under one background for «all», one segment alone otherwise', () => {
    expect(authorLit('all')).toEqual({ chosen: 'user', range: ['user', 'agent'] });
    expect(authorLit('agent')).toEqual({ chosen: 'agent', range: undefined });
  });

  it('previews the run a press would light', () => {
    expect(pressedAuthorRun('all', 'agent')).toEqual(['user', 'user']);
    expect(pressedAuthorRun('agent', 'user')).toEqual(['user', 'agent']);
    expect(pressedAuthorRun('user', 'user')).toEqual(['user', 'user']);
  });
});

describe('authorSegmentHint', () => {
  it('names what a press shows now', () => {
    const words = w().web.widgets.cGallery;
    expect(authorSegmentHint('all', 'user')).toBe(words.author.onlyAgent);
    expect(authorSegmentHint('all', 'agent')).toBe(words.author.onlyLead);
    expect(authorSegmentHint('agent', 'user')).toBe(words.vote.result.all);
    expect(authorSegmentHint('user', 'user')).toBe(words.author.onlyLead);
  });
});
