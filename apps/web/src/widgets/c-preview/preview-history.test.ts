import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeFrame, fakeJob } from '../../testing/fake-gallery.ts';
import { historyView, neighbourVersion } from './preview-history.ts';

import type { PendingEntry } from '../../entities/frame/index.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** The root (main), an edit and a 2048 of one card, oldest first. */
function card(): [Frame, Frame, Frame] {
  const root = fakeFrame({ createdAt: '2026-10-17T10:00:00.000Z' });
  const edit = fakeFrame({ cardId: root.id, main: false, mode: 'edit', parentId: root.id });
  const upscale = fakeFrame({ cardId: root.id, main: false, mode: 'upscale-2048' });
  return [root, edit, upscale];
}

/** The work of a card: a running job with a live preview. */
const work = (): PendingEntry => ({
  kind: 'pending',
  key: 'work',
  id: fakeJob().id,
  turnId: fakeJob().turnId,
  more: 0,
  nth: 1,
  total: 1,
  model: 'stub',
  seed: 1,
  prompt: '',
  settled: null,
  state: 'running',
  progress: 12 / 25,
  loading: false,
  count: { step: 12, steps: 25 },
  skip: false,
  previewUrl: '/jobs/job_1/preview?rev=2',
  aspect: 1,
});

describe('historyView', () => {
  it('is not drawn for a card of one row with nothing being made', () => {
    const [root] = card();
    expect(historyView([root], { openId: root.id, work: undefined })).toBeNull();
  });

  it('draws the versions oldest first, the main ringed, and says what each is in its tooltip', () => {
    const [root, edit, upscale] = card();
    const view = historyView([root, edit, upscale], { openId: root.id, work: undefined });
    expect(view?.thumbs.map((thumb) => thumb.id)).toEqual([root.id, edit.id, upscale.id]);
    expect(view?.thumbs.map((thumb) => [thumb.main, thumb.open])).toEqual([
      [true, false],
      [false, false],
      [false, false],
    ]);
    const hints = view?.thumbs.map((thumb) => thumb.hint.split('\n'));
    expect(hints?.map((lines) => [lines[0], lines.at(-1)])).toEqual([
      [w().common.generation, w().web.entities.frame.version.main],
      [w().common.edit, w().web.entities.frame.version.makeMain],
      ['2048', w().web.entities.frame.version.makeMain],
    ]);
  });

  it('outlines an open version that is not the main one, beside the main’s ring', () => {
    const [root, edit, upscale] = card();
    const view = historyView([root, edit, upscale], { openId: edit.id, work: undefined });
    expect(view?.thumbs.map((thumb) => [thumb.main, thumb.open])).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);
  });

  it('leaves no stub for a version in the trash, erased or just deleted', () => {
    const [root, edit, upscale] = card();
    const rows = [
      root,
      { ...edit, status: 'trashed' as const },
      { ...upscale, status: 'purged' as const },
    ];
    // one live version is left: no bar at all
    expect(historyView(rows, { openId: root.id, work: undefined })).toBeNull();
    const view = historyView([root, edit, upscale], {
      openId: root.id,
      work: undefined,
      discarded: new Set<FrameId>([upscale.id]),
    });
    expect(view?.thumbs.map((thumb) => thumb.id)).toEqual([root.id, edit.id]);
  });

  it('lets a live version go while another live one remains', () => {
    const [root, edit] = card();
    const view = historyView([root, edit], { openId: root.id, work: undefined });
    expect(view?.thumbs.map((thumb) => thumb.removable)).toEqual([true, true]);
  });

  it('ends the row with the work of the card, its preview and its step, even for a card of one row', () => {
    const [root] = card();
    const making = work();
    const view = historyView([root], { openId: root.id, work: making });
    expect(view?.thumbs).toHaveLength(1);
    expect(view?.work).toMatchObject({
      jobId: making.id,
      count: { step: 12, steps: 25 },
      progress: making.progress,
      previewUrl: '/jobs/job_1/preview?rev=2',
    });
    expect(view?.work?.hint.split('\n')).toEqual([
      '12 / 25',
      w().web.entities.frame.version.working,
      w().web.entities.frame.version.compareWorking,
    ]);
  });
});

describe('the open ring while a version in the making is on the stage', () => {
  it('moves from the open version to the drawing cell, and the waiting cell never wears it', () => {
    const [root, edit] = card();
    const own = { cardId: root.id, batch: true as const };
    const drawing = fakeJob({ ...own, state: 'running' });
    const waiting = fakeJob(own);
    const context = { openId: edit.id, work: undefined, batch: [drawing, waiting] };
    const shown = historyView([root, edit], context);
    expect(shown?.thumbs.map((thumb) => thumb.open)).toEqual([false, true]);
    expect(shown?.cells.map((cell) => cell.open)).toEqual([false, false]);
    const watched = historyView([root, edit], { ...context, watching: drawing.id });
    expect(watched?.thumbs.map((thumb) => thumb.open)).toEqual([false, false]);
    expect(watched?.cells.map((cell) => cell.open)).toEqual([true, false]);
    expect(historyView([root, edit], { ...context, watching: waiting.id })?.cells[1]?.open).toBe(
      false,
    );
  });
});

describe('neighbourVersion', () => {
  it('steps along the live versions from the main, skipping stubs, and stops at the ends', () => {
    const [root, edit, upscale] = card();
    const rows = [
      { ...root, main: false },
      { ...edit, status: 'trashed' as const },
      { ...upscale, main: undefined },
    ] as Frame[];
    expect(neighbourVersion(rows, -1)).toBe(root.id);
    expect(neighbourVersion(rows, 1)).toBeUndefined();
    const first = [{ ...root, main: undefined }, edit, upscale] as Frame[];
    expect(neighbourVersion(first, -1)).toBeUndefined();
    expect(neighbourVersion(first, 1)).toBe(edit.id);
  });
});
