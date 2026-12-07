import { describe, expect, it } from 'vitest';

import type { FrameId } from '@onart/contracts';

import { fakeId } from '../../testing/fake-ids.ts';
import { stepOrder } from './preview-order.ts';

const [a, b, c, version] = [1, 2, 3, 4].map((n) => fakeId('frm', n) as FrameId) as [
  FrameId,
  FrameId,
  FrameId,
  FrameId,
];

describe('stepOrder', () => {
  it('is the gallery’s order while it holds the open frame', () => {
    expect(stepOrder([a, b, c], [], b)).toEqual([a, b, c]);
  });

  it('keeps the order the frame had when a dislike takes it out of the gallery, so the arrows go on from it', () => {
    expect(stepOrder([a, c], [a, b, c], b)).toEqual([a, b, c]);
  });

  it('has nothing to step through for a frame neither order knows, or none open', () => {
    expect(stepOrder([a], [a, c], b)).toEqual([]);
    expect(stepOrder([a], [a], null)).toEqual([]);
  });

  it('steps from a version that is not its card’s main by the main’s place', () => {
    // the gallery lists the card by its main `b`: the open version `version` is nowhere in it
    expect(stepOrder([a, b, c], [], version)).toEqual([]);
    expect(stepOrder([a, b, c], [], version, b)).toEqual([a, b, c]);
    expect(stepOrder([a, c], [a, b, c], version, b)).toEqual([a, b, c]);
    expect(stepOrder([a, c], [a, c], version, b)).toEqual([]);
  });
});
