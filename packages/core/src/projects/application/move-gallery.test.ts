import { describe, expect, it } from 'vitest';

import { settle } from '../../testing/index.ts';
import {
  moveGalleryWorld as setup,
  NEW,
  OLD,
  project,
  sidecar,
} from '../../testing/move-gallery-world.ts';
import { SPACE_MARGIN_BYTES } from './copy-items.ts';

describe('gallery.move', () => {
  it('clears the old gallery of what the copy proved and ends done with stayed 0', async () => {
    const t = setup();

    const first = await t.gallery.move({ to: NEW });
    expect(first).toMatchObject({
      state: 'moving',
      from: OLD,
      to: NEW,
      phase: 'copying',
      files: 4,
    });
    await t.finished();

    expect(t.gallery.status()).toEqual({
      state: 'done',
      from: OLD,
      to: NEW,
      projects: 2,
      files: 4,
      bytes: first.state === 'moving' ? first.bytes : -1,
      stayed: 0,
    });
    expect(t.files.read(`${NEW}\\fern\\t\\a.png`)).toBe('png-a');
    expect(t.files.read(`${NEW}\\side\\_refs\\r.png`)).toBe('ref');
    expect(t.files.read('F:\\Moved\\away\\t\\z.png')).toBeUndefined();
    expect(JSON.parse(t.files.read(`${NEW}\\fern\\t\\a.json`) ?? '')).toMatchObject({
      files: { image: { win: `${NEW}\\fern\\t\\a.png` } },
    });
    // the old gallery holds no file the copy proved, and the journal's entry ended
    expect([...t.files.disk.keys()].filter((path) => path.startsWith('e:\\gallery'))).toEqual([]);
    expect(t.disk.removed).toHaveLength(4);
    expect(t.files.made).toEqual([NEW]); // the new gallery is made, and marked, before the first copy
    expect(t.journal.phases).toEqual(['filling', 'switched']);
    expect(t.journal.entry).toBeUndefined();
    expect(t.files.read('D:\\away\\t\\z.png')).toBe('z');
    expect(t.store.calls).toEqual([
      {
        from: OLD,
        to: NEW,
        projectIds: ['prj_fern000000', 'prj_side000000'],
        trash: `${OLD}\\_trash`,
      },
    ]);
    expect(t.saved).toEqual([NEW]);
    expect(t.queue.paused).toBe(1);
    expect(t.queue.released).toBe(1);
    expect(t.events().map((e) => (e.data as { phase?: string }).phase ?? 'done')).toEqual([
      'checking',
      'copying',
      'switching',
      'clearing',
      'done',
    ]);
  });

  it('answers moving from the claim, while the files are still being read, and gives the last status back when the start is refused', async () => {
    const t = setup();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const freeBytes = t.files.freeBytes.bind(t.files);
    t.files.freeBytes = async (folder) => {
      await gate;
      return freeBytes(folder);
    };
    t.files.free = SPACE_MARGIN_BYTES;

    const refused = t.gallery.move({ to: NEW }).catch((error: unknown) => error);
    await settle();

    expect(t.gallery.status()).toEqual({
      state: 'moving',
      from: OLD,
      to: NEW,
      phase: 'checking',
      files: 0,
      filesDone: 0,
      bytes: 0,
      bytesDone: 0,
    });
    expect(t.events().map((e) => (e.data as { state: string }).state)).toEqual(['moving']);
    open();
    expect(await refused).toMatchObject({ code: 'CONFLICT', details: { reason: 'low-disk' } });
    expect(t.gallery.status()).toEqual({ state: 'idle' });
    expect(t.events().map((e) => (e.data as { state: string }).state)).toEqual(['moving', 'idle']);
  });

  it('moves frames of both layouts: in a thread folder and straight in the project root', async () => {
    const t = setup({
      extra: {
        [`${OLD}\\fern\\new_s1.png`]: 'png-new',
        [`${OLD}\\fern\\new_s1.json`]: sidecar(`${OLD}\\fern\\new_s1.png`),
      },
    });

    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status()).toMatchObject({ state: 'done', projects: 2, files: 6 });
    expect(t.files.read(`${NEW}\\fern\\t\\a.png`)).toBe('png-a');
    expect(t.files.read(`${NEW}\\fern\\new_s1.png`)).toBe('png-new');
    expect(JSON.parse(t.files.read(`${NEW}\\fern\\new_s1.json`) ?? '')).toMatchObject({
      files: { image: { win: `${NEW}\\fern\\new_s1.png` } },
    });
    expect(JSON.parse(t.files.read(`${NEW}\\fern\\t\\a.json`) ?? '')).toMatchObject({
      files: { image: { win: `${NEW}\\fern\\t\\a.png` } },
    });
    expect(t.files.read(`${OLD}\\fern\\new_s1.png`)).toBeUndefined();
  });

  it('moves a project in the trash too, which can come back, and counts only the live ones', async () => {
    const t = setup();
    const side = t.projects.findBySlug('side');
    t.projects.softBury(side?.id ?? 'prj_0000000000', '2026-10-17T08:00:00.000Z');

    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status()).toMatchObject({ state: 'done', projects: 1, files: 4 });
    expect(t.files.read(`${NEW}\\side\\_refs\\r.png`)).toBe('ref');
    expect(t.store.calls[0]?.projectIds).toContain(side?.id);
  });

  it('refuses while a job runs or waits, and holds nothing', async () => {
    const t = setup();
    t.queue.busyWith = 'a job runs or waits';
    await expect(t.gallery.move({ to: NEW })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    expect(t.queue.paused).toBe(0);
    expect(t.gallery.status()).toEqual({ state: 'idle' });
    expect(t.events()).toEqual([]);
  });

  it('refuses a second move while one runs', async () => {
    const t = setup();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const freeBytes = t.files.freeBytes.bind(t.files);
    t.files.freeBytes = async (folder) => {
      await gate;
      return freeBytes(folder);
    };
    const one = t.gallery.move({ to: NEW });
    await expect(t.gallery.move({ to: 'G:\\Other' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'running' },
    });
    open();
    await one;
    await t.finished();
    expect(t.gallery.status().state).toBe('done');
  });

  it('refuses a folder the output-root policy refuses, and a pair that nests', async () => {
    const t = setup();
    t.state.judge = { message: 'The gallery folder C:\\x is on drive C:', reason: 'system-drive' };
    await expect(t.gallery.move({ to: 'C:\\x' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'to', reason: 'system-drive' },
    });
    t.state.judge = { message: 'inside models', reason: 'inside', what: 'models' };
    await expect(t.gallery.move({ to: 'C:\\x' })).rejects.toMatchObject({
      details: { key: 'to', reason: 'inside', what: 'models' },
    });
    t.state.judge = undefined;
    await expect(t.gallery.move({ to: `${OLD}\\inside` })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'to', reason: 'inside', what: 'gallery' },
    });
    await expect(t.gallery.move({ to: 'E:\\' })).rejects.toMatchObject({
      details: { key: 'to', reason: 'holds', what: 'gallery' },
    });
    await expect(t.gallery.move({ from: 'G:\\empty', to: NEW })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'from' },
    });
    expect(t.queue.paused).toBe(0);
  });

  it('refuses a drive too small for the files, and frees the queue', async () => {
    const t = setup();
    t.files.free = SPACE_MARGIN_BYTES + 5; // the copy needs 5 + 6 + 3 + 3 bytes
    await expect(t.gallery.move({ to: NEW })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'low-disk' },
    });
    expect(t.queue.released).toBe(1);
    expect(t.files.written).toEqual([]);
    expect(t.gallery.status()).toEqual({ state: 'idle' });
  });

  it('refuses a target whose drive does not answer for its room, and frees the queue', async () => {
    const t = setup();
    t.files.freeBytes = () => Promise.resolve(undefined);
    await expect(t.gallery.move({ to: NEW })).rejects.toThrow('free room');
    expect(t.queue.released).toBe(1);
    expect(t.files.written).toEqual([]);
  });

  it('refuses a target that already holds a different file with the same name', async () => {
    const t = setup();
    t.files.put(`${NEW}\\fern\\t\\a.png`, 'something else');
    await expect(t.gallery.move({ to: NEW })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'to', reason: 'occupied', path: `${NEW}\\fern\\t\\a.png` },
    });
    expect(t.queue.released).toBe(1);
  });

  it('leaves the rows alone when the copy fails midway, and reports what was copied', async () => {
    const t = setup();
    t.files.failOn = 'b.png';

    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status()).toMatchObject({
      state: 'failed',
      from: OLD,
      to: NEW,
      copied: 2,
      cause: 'copy',
      reason: expect.stringContaining('b.png') as string,
    });
    expect(t.store.calls).toEqual([]);
    expect(t.saved).toEqual([]);
    expect(t.queue.released).toBe(1);
    expect(t.files.read(`${OLD}\\fern\\t\\b.png`)).toBe('png-b!');
    expect(t.files.read(`${NEW}\\fern\\t\\a.png`)).toBe('png-a');
    expect(t.failures).toHaveLength(1);
  });

  it('skips what an earlier failed run copied when it is tried again', async () => {
    const t = setup();
    t.files.failOn = 'b.png';
    await t.gallery.move({ to: NEW });
    await t.finished();
    const firstRun = t.files.written.length;

    t.files.failOn = undefined;
    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status().state).toBe('done');
    expect(t.files.written.length - firstRun).toBe(2);
    expect(t.store.calls).toHaveLength(1);
  });

  it('fails without moving when the old gallery changed while it was copied', async () => {
    const t = setup();
    const copy = t.files.copy.bind(t.files);
    t.files.copy = (source, target, options) => {
      t.files.put(`${OLD}\\fern\\t\\late.png`, 'new frame');
      return copy(source, target, options);
    };
    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status()).toMatchObject({
      state: 'failed',
      cause: 'changed',
      reason: expect.stringContaining('changed while it was copied') as string,
    });
    expect(t.store.calls).toEqual([]);
  });

  it('reports a failed rewrite as a failed move and keeps the copies', async () => {
    const t = setup();
    t.store.failWith = new Error('database is locked');
    await t.gallery.move({ to: NEW });
    await t.finished();
    expect(t.gallery.status()).toMatchObject({
      state: 'failed',
      reason: 'database is locked',
      cause: 'copy',
      copied: 4,
    });
    expect(t.saved).toEqual([]);
    expect(t.queue.released).toBe(1);
  });

  it('is done with defaultNotSaved when the default folder cannot be saved', async () => {
    const t = setup();
    t.state.saveFails = true;
    await t.gallery.move({ to: NEW });
    await t.finished();
    expect(t.gallery.status()).toMatchObject({
      state: 'done',
      defaultNotSaved: true,
    });
    expect(t.failures).toHaveLength(1);
    expect(t.store.calls).toHaveLength(1);
  });

  it('can be told which folder to move from', async () => {
    const t = setup({ projects: [project('away', 'D:\\away')] });
    await t.gallery.move({ from: 'D:\\away', to: NEW });
    await t.finished();
    expect(t.gallery.status()).toMatchObject({ state: 'done', from: 'D:\\away', files: 1 });
    // only a move of the gallery itself changes where new projects land
    expect(t.saved).toEqual([]);
  });

  it('refuses writers of the gallery while it moves, and waits for the ones running', async () => {
    const t = setup();
    let finish!: () => void;
    const early = t.gallery.guard(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const scan = t.files.scan.bind(t.files);
    t.files.scan = async (root, signal) => {
      await gate;
      return scan(root, signal);
    };
    const starting = t.gallery.move({ to: NEW });
    // the claim is made: a new writer is refused at once
    expect(() => t.gallery.guard(() => Promise.resolve())).toThrow(
      expect.objectContaining({ code: 'CONFLICT' }) as Error,
    );
    open();
    // the earlier writer has not settled: the move has not scanned yet, and says it is checking
    await Promise.resolve();
    expect(t.gallery.status()).toMatchObject({ state: 'moving', phase: 'checking' });
    finish();
    await early;
    await starting;
    await t.finished();
    expect(t.gallery.status().state).toBe('done');
    expect(t.gallery.guard(() => 'ok')).toBe('ok');
  });

  it('stops a copy at shutdown without publishing its end', async () => {
    const t = setup();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const copy = t.files.copy.bind(t.files);
    t.files.copy = async (source, target, options) => {
      await gate;
      return copy(source, target, options);
    };
    await t.gallery.move({ to: NEW });
    const stopping = t.gallery.stop();
    open();
    await stopping;
    expect(t.queue.released).toBe(1);
    expect(t.store.calls).toEqual([]);
    expect(t.events().map((e) => (e.data as { state: string }).state)).toEqual([
      'moving',
      'moving',
    ]);
    await expect(t.gallery.move({ to: NEW })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
