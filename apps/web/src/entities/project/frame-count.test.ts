import { describe, expect, it } from 'vitest';

import { countLabel, unvotedLabel } from './frame-count.ts';

describe('the frame count', () => {
  it('is empty until the page arrives', () => {
    expect(countLabel(undefined)).toBeNull();
  });

  it('counts the frames of the page', () => {
    expect(countLabel({ items: [], nextCursor: null })).toBe('0');
    expect(countLabel({ items: [1, 2, 3], nextCursor: null })).toBe('3');
  });

  it('adds a plus when more pages follow', () => {
    expect(countLabel({ items: [1, 2], nextCursor: 'next' })).toBe('2+');
  });
});

describe('the count of the frames without a vote', () => {
  const page = (count: number, nextCursor: string | null = null) => ({
    items: Array.from({ length: count }),
    nextCursor,
  });

  it('is the total less the liked and the disliked, never below zero', () => {
    expect(unvotedLabel(7, page(2), page(1))).toBe('4');
    expect(unvotedLabel(1, page(2), page(1))).toBe('0');
  });

  it('says nothing while a part is on its way, or when more votes stand than a page holds', () => {
    expect(unvotedLabel(undefined, page(0), page(0))).toBeNull();
    expect(unvotedLabel(7, undefined, page(0))).toBeNull();
    expect(unvotedLabel(900, page(500, 'more'), page(0))).toBeNull();
  });
});
