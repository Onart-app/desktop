import { describe, expect, it } from 'vitest';

import { fakeFrame, fakeId, fakeJob } from '../../testing/fake-gallery.ts';
import { buildSections, frameCards } from './sections.ts';

import type { FrameEntry, GalleryEntry, SectionsInput } from './sections.ts';
import type { CardId, Frame, TurnListItem } from '@onart/contracts';

const CARD = fakeId('crd', 7) as CardId;
const TURN = fakeId('trn', 21);
const VERSION_TURN = fakeId('trn', 22);

const frames = (entries: readonly GalleryEntry[]): FrameEntry[] =>
  entries.filter((entry): entry is FrameEntry => entry.kind === 'frame');

const plain = (over: Partial<SectionsInput>) =>
  buildSections({ frames: [], turns: [], jobs: [], grouped: false, ...over });

/** A generation turn whose one frame is the summary of a card's main. */
const turnOf = (id: string, summaries: object[], jobs: object[] = []): TurnListItem =>
  ({
    turn: {
      id,
      kind: 'generate',
      author: 'user',
      createdAt: '2026-10-17T10:00:00.000Z',
      prompt: `prompt of ${id}`,
      profile: 'standard',
      model: 'stub',
      mode: 'txt2img',
      count: summaries.length,
    },
    frames: summaries.map((one) => ({
      status: 'active',
      comment: null,
      width: 100,
      height: 50,
      ...one,
    })),
    jobs,
    notes: [],
  }) as unknown as TurnListItem;

describe('the tile of a card', () => {
  it('carries the card and the number of its versions, from a frame and from a group summary', () => {
    const main: Frame = fakeFrame({ cardId: CARD, versionCount: 3 });
    const alone = fakeFrame();
    const entries = frames(plain({ frames: [main, alone] })[0]?.entries ?? []);
    expect(entries.map((e) => [e.cardId, e.versions])).toEqual([
      [CARD, 3],
      [alone.id, 1],
    ]);

    const summary = { id: main.id, cardId: CARD, versionCount: 2, mode: 'upscale-2048' };
    const grouped = buildSections({
      frames: [],
      turns: [turnOf(TURN, [summary])],
      jobs: [],
      grouped: true,
    });
    expect(frames(grouped[0]?.entries ?? [])[0]).toMatchObject({
      cardId: CARD,
      versions: 2,
      badge: { cutout: false, size: '2K' },
    });
  });

  it('lists the cards of the display order, by frame', () => {
    const main = fakeFrame({ cardId: CARD });
    const alone = fakeFrame();
    expect(frameCards(plain({ frames: [main, alone] }))).toEqual(
      new Map([
        [main.id, CARD],
        [alone.id, alone.id],
      ]),
    );
  });
});

describe('the work on a card’s tile', () => {
  const main = fakeFrame({ cardId: CARD, turnId: TURN });
  const running = fakeJob({
    turnId: VERSION_TURN,
    cardId: CARD,
    state: 'running',
    progress: { phase: 'running', step: 3, steps: 10 },
  });
  const waiting = fakeJob({ turnId: VERSION_TURN, cardId: CARD, state: 'queued' });

  it('draws a job of the card on the card’s tile and gives it no pending tile of its own', () => {
    const entries = plain({ frames: [main], jobs: [waiting, running] })[0]?.entries ?? [];
    expect(entries).toHaveLength(1);
    const tile = entries[0] as FrameEntry;
    expect(tile.work).toMatchObject({ kind: 'pending', id: running.id, state: 'running', more: 1 });
    expect(tile.work?.count).toEqual({ step: 3, steps: 10 });
  });

  it('keeps a job of no card as a pending tile, before the frames', () => {
    const own = fakeJob({ turnId: TURN, state: 'queued' });
    const entries = plain({ frames: [main], jobs: [own, running] })[0]?.entries ?? [];
    expect(entries.map((e) => e.kind)).toEqual(['pending', 'frame']);
    expect((entries[1] as FrameEntry).work?.id).toBe(running.id);
  });

  it('draws nothing for a card with no tile on screen', () => {
    const sections = plain({ frames: [fakeFrame()], jobs: [running] });
    expect(sections[0]?.entries.map((e) => e.kind)).toEqual(['frame']);
    expect((sections[0]?.entries[0] as FrameEntry).work).toBeUndefined();
  });

  it('puts the work of the rows view on the tile in the group the card stands under, and leaves the version’s own turn empty', () => {
    const turns = [
      turnOf(VERSION_TURN, [], [{ id: running.id, state: 'running' }]),
      turnOf(TURN, [{ id: main.id, cardId: CARD, versionCount: 2 }]),
    ];
    const sections = buildSections({ frames: [], turns, jobs: [running], grouped: true });
    expect(sections.map((s) => s.key)).toEqual([TURN]);
    expect((sections[0]?.entries[0] as FrameEntry).work?.id).toBe(running.id);
  });

  it('leaves a section that takes no work as it was (same object)', () => {
    const turns = [turnOf(TURN, [{ id: main.id }])];
    const first = buildSections({ frames: [], turns, jobs: [], grouped: true });
    const second = buildSections({ frames: [], turns, jobs: [running], grouped: true });
    expect(second[0]?.entries[0]).toBe(first[0]?.entries[0]);
  });
});
