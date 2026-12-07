import { describe, expect, it } from 'vitest';

import { requestMates } from './request-mates.ts';

import type { GallerySection } from './sections.ts';

const frame = (id: string) =>
  ({ kind: 'frame', id }) as unknown as GallerySection['entries'][number];
const pending = { kind: 'pending' } as unknown as GallerySection['entries'][number];

const sections = [
  {
    key: 'a',
    turn: {},
    entries: [frame('frm_1'), pending, frame('frm_2'), frame('frm_3')],
    notes: [],
  },
  { key: 'b', turn: {}, entries: [frame('frm_4')], notes: [] },
  { key: 'c', entries: [frame('frm_5'), frame('frm_6')], notes: [] },
] as unknown as GallerySection[];

describe('requestMates', () => {
  it('lists the other finished frames of the group that holds the frame', () => {
    expect(requestMates(sections, ['frm_2'])).toEqual(['frm_1', 'frm_3']);
  });

  it('is empty for a frame alone in its request, a frame of no request and a frame not on screen, and several frames', () => {
    expect(requestMates(sections, ['frm_4'])).toEqual([]);
    expect(requestMates(sections, ['frm_5'])).toEqual([]);
    expect(requestMates(sections, ['frm_9'])).toEqual([]);
    expect(requestMates(sections, ['frm_1', 'frm_2'])).toEqual([]);
  });
});
