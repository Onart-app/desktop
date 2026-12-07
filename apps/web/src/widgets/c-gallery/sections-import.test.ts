import { describe, expect, it } from 'vitest';

import { fakeFrame, fakeId, fakeImported, fakeJob } from '../../testing/fake-gallery.ts';
import { buildSections, frameOrder } from './sections.ts';

import type { ImportListItem, TurnListItem } from '@onart/contracts';

const TRN_A = fakeId('trn', 11);

/** A generation turn with these frames, for the groups that stand beside an upload's. */
const turnItem = (id: string, frames: { id: string }[]): TurnListItem =>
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
      count: frames.length,
    },
    frames: frames.map((f) => ({
      id: f.id,
      status: 'active',
      comment: null,
      width: 100,
      height: 50,
    })),
    jobs: [],
    notes: [],
  }) as unknown as TurnListItem;

describe('own pictures', () => {
  const base = { turns: [], jobs: [], grouped: false, vote: 'not-dislike' } as const;

  const importItem = (
    id: string,
    frames: { id: string; vote?: 'like' | 'dislike'; status?: string }[],
  ): ImportListItem =>
    ({
      kind: 'import',
      upload: {
        id,
        kind: 'import',
        author: 'user',
        createdAt: '2026-10-18T14:02:00.000Z',
        count: frames.length,
      },
      frames: frames.map((f) => ({
        id: f.id,
        status: f.status ?? 'active',
        ...(f.vote === undefined ? {} : { vote: f.vote }),
        comment: null,
        width: 100,
        height: 50,
      })),
    }) as unknown as ImportListItem;

  it('keeps the plain gallery to the pending tiles and the frames: the add bar is no entry', () => {
    const job = fakeJob({ state: 'queued' });
    const sections = buildSections({ ...base, frames: [fakeFrame()], jobs: [job] });
    expect(sections[0]?.entries.map((e) => e.kind)).toEqual(['pending', 'frame']);
    expect(buildSections({ ...base, frames: [] })).toEqual([]);
  });

  it('starts the grouped view with the newest group, upload or request, and the frame order follows', () => {
    const upload = buildSections({
      ...base,
      frames: [],
      turns: [importItem('trn_up', [{ id: 'frm_1' }]), turnItem(TRN_A, [{ id: 'frm_2' }])],
      grouped: true,
    });
    expect(upload.map((s) => s.key)).toEqual(['trn_up', TRN_A]);
    expect(frameOrder(upload)).toEqual(['frm_1', 'frm_2']);
    expect(buildSections({ ...base, frames: [], turns: [], grouped: true })).toEqual([]);
  });

  it('makes a group of every upload, newest first, under an upload head and with its own marks', () => {
    const turns = [
      importItem('trn_up', [{ id: 'frm_1' }, { id: 'frm_2', vote: 'like' }]),
      turnItem(TRN_A, [{ id: 'frm_3' }]),
    ];
    const sections = buildSections({ ...base, frames: [], turns, grouped: true });
    expect(sections.map((s) => s.key)).toEqual(['trn_up', TRN_A]);
    expect(sections[0]?.upload).toMatchObject({ id: 'trn_up', count: 2 });
    expect(sections[0]?.turn).toBeUndefined();
    expect(sections[0]?.entries).toMatchObject([
      { id: 'frm_2', imported: true, uploaded: false },
      { id: 'frm_1', imported: true, uploaded: false },
    ]);
    expect(sections[1]?.entries[0]).toMatchObject({ imported: false });
  });

  it('filters the liked frames of an upload, drops its trashed ones and leaves it out when none is left', () => {
    const turns = [
      importItem('trn_up', [{ id: 'frm_1', vote: 'like' }, { id: 'frm_2' }]),
      importItem('trn_gone', [{ id: 'frm_3', status: 'trashed' }]),
    ];
    const liked = buildSections({
      ...base,
      frames: [],
      turns,
      grouped: true,
      vote: 'like',
    });
    expect(liked.map((s) => s.key)).toEqual(['trn_up']);
    expect(liked[0]?.entries).toHaveLength(1);
  });

  it('marks an uploaded frame of the plain gallery, not a child of one and not a generated one', () => {
    const uploaded = fakeImported();
    const child = fakeImported({ upload: undefined, mode: 'upscale-2048', parentId: uploaded.id });
    const generated = fakeFrame();
    const sections = buildSections({
      ...base,
      frames: [uploaded, child, generated],
    });
    expect(sections[0]?.entries).toMatchObject([
      { imported: true, uploaded: true, badge: null },
      { imported: true, uploaded: false, badge: { cutout: false, size: '2K' } },
      { imported: false, uploaded: false },
    ]);
  });
});
