import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeFrame, fakeJob } from '../../testing/fake-gallery.ts';
import { modelInfoFixture } from '../../testing/fixtures.ts';
import { isMaskedFrame } from './mask.ts';
import { mainOf } from './marks.ts';
import { liveVersions, newestVersion, passMain } from './versions.ts';
import { versionKind, versionKindWord } from './version-words.ts';

import type { Frame } from '@onart/contracts';

/** A card of three versions: the root is main and holds the marks; the others are plain versions. */
function card(): [Frame, Frame, Frame] {
  const root = fakeFrame({ vote: 'like', favorite: true, comment: 'keep' });
  const edit = fakeFrame({ cardId: root.id, main: false, mode: 'edit', parentId: root.id });
  const upscale = fakeFrame({ cardId: root.id, main: false, mode: 'upscale-2048' });
  return [root, edit, upscale];
}

describe('the rows of a card', () => {
  it('finds the main among the active rows, never a trashed one', () => {
    const [root, edit, upscale] = card();
    expect(mainOf([root, edit, upscale])?.id).toBe(root.id);
    expect(mainOf([{ ...root, status: 'trashed' }, edit])).toBeUndefined();
    expect(
      liveVersions([root, { ...edit, status: 'purged' }, upscale]).map((row) => row.id),
    ).toEqual([root.id, upscale.id]);
  });

  it('names the newest version of a card: the seed its request draws now, else the live row made last', () => {
    const [root, edit, upscale] = card();
    const rows = [
      { ...root, createdAt: '2026-10-17T10:00:00.000Z' },
      { ...edit, createdAt: '2026-10-17T12:00:00.000Z' },
      { ...upscale, createdAt: '2026-10-17T11:00:00.000Z' },
    ] as Frame[];
    const own = { cardId: root.id, batch: true as const };
    expect(newestVersion(rows, root.id, []).landed?.id).toBe(edit.id);
    // a trashed row is no version to open
    const trashed = rows.map((row) =>
      row.id === edit.id ? { ...row, status: 'trashed' as const } : row,
    );
    expect(newestVersion(trashed, root.id, []).landed?.id).toBe(upscale.id);
    // only a seed of the card's own request that the engine draws now is its newest version
    const waiting = fakeJob(own);
    const edits = fakeJob({ cardId: root.id, state: 'running' });
    const other = fakeJob({ cardId: fakeFrame().id, batch: true, state: 'running' });
    expect(newestVersion(rows, root.id, [waiting, edits, other]).making).toBeUndefined();
    const drawing = fakeJob({ ...own, state: 'running' });
    expect(newestVersion(rows, root.id, [waiting, drawing])).toMatchObject({
      making: { id: drawing.id },
      landed: { id: edit.id },
    });
  });

  it('passes the main on with the marks the old main held, as the studio will answer', () => {
    const [root, edit, upscale] = card();
    const after = passMain([root, edit, upscale], edit.id);
    const [oldMain, newMain, other] = after;
    expect(newMain).toMatchObject({ id: edit.id, vote: 'like', favorite: true, comment: 'keep' });
    expect(newMain?.main).toBeUndefined();
    expect(oldMain).toMatchObject({ id: root.id, main: false });
    expect(oldMain?.vote).toBeUndefined();
    expect(oldMain?.favorite).toBeUndefined();
    expect(oldMain?.comment).toBeUndefined();
    expect(other).toEqual(upscale);
  });

  it('changes nothing for the main itself or a frame that is not in the card', () => {
    const [root, edit] = card();
    expect(passMain([root, edit], root.id)).toEqual([root, edit]);
    expect(passMain([root, edit], fakeFrame().id)).toEqual([root, edit]);
  });
});

describe('what made a version', () => {
  it('names a procedure by its mode, an edit, a detail, an upload and a plain generation', () => {
    const root = fakeFrame();
    const words = [
      fakeFrame({ mode: 'upscale-2048', parentId: root.id }),
      fakeFrame({ mode: 'cutout', parentId: root.id }),
      fakeFrame({ mode: 'edit', parentId: root.id }),
      fakeFrame({ mode: 'img2img', profile: 'detail', parentId: root.id }),
      root,
    ].map((frame) => versionKindWord(frame));
    expect(words).toEqual([
      '2048',
      w().common.noBackground,
      w().common.edit,
      w().common.detail,
      w().common.generation,
    ]);
    expect(versionKind(fakeFrame({ mode: 'img2img', profile: 'detail' }))).toBe('generation');
  });

  it('reads an edit and a refine from the model, and a stored `edit` frame by its name once the model is gone', () => {
    const rework = {
      name: 'rework',
      label: 'Rework',
      inputs: { refs: { min: 1, max: 2 }, init: false, mask: false, size: 'firstRef' as const },
    };
    const other = { ...modelInfoFixture(), id: 'other', modes: [rework], refine: { to: 'ultra' } };
    const frame = fakeFrame({ model: 'other', mode: 'rework' });
    expect(versionKind(frame, [other])).toBe('edit');
    expect(versionKind(frame)).toBe('generation');
    expect(versionKind(fakeFrame({ model: 'gone', mode: 'edit' }))).toBe('edit');
    const refined = fakeFrame({
      model: 'other',
      mode: 'img2img',
      profile: 'ultra',
      parentId: frame.id,
    });
    expect(versionKind(refined, [other])).toBe('detail');
  });

  it('calls a frame made from an init image and a mask an edit, whatever its mode is called', () => {
    const frame = fakeFrame({ mode: 'repaint', init: 'd'.repeat(64), mask: 'e'.repeat(64) });
    expect(versionKind(frame)).toBe('edit');
    expect(versionKind(fakeFrame({ mode: 'repaint', init: 'd'.repeat(64) }))).toBe('generation');
  });

  it("tells a detail version from an area edit by what the frame's mode takes: a mask taken by a mode that takes none is the detail areas'", () => {
    const inputs = { refs: null, init: true, size: 'init' as const };
    const repaint = { name: 'repaint', label: 'Repaint', inputs: { ...inputs, mask: true } };
    const restyle = { name: 'restyle', label: 'Restyle', inputs: { ...inputs, mask: false } };
    const model = { ...modelInfoFixture(), id: 'other', modes: [repaint, restyle] };
    const made = { model: 'other', init: 'd'.repeat(64), mask: 'e'.repeat(64) };
    expect(versionKind(fakeFrame({ ...made, mode: 'repaint' }), [model])).toBe('edit');
    expect(versionKind(fakeFrame({ ...made, mode: 'restyle' }), [model])).toBe('detail');
    expect(isMaskedFrame(fakeFrame({ ...made, mode: 'restyle' }), [restyle])).toBe(false);
    expect(isMaskedFrame(fakeFrame({ ...made, mode: 'repaint' }), [repaint])).toBe(true);
  });
});
