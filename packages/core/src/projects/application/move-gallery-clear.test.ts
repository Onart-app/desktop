import { describe, expect, it } from 'vitest';

import { settle } from '../../testing/index.ts';
import {
  moveGalleryWorld as setup,
  NEW,
  OLD,
  project,
  sidecar,
} from '../../testing/move-gallery-world.ts';
import { isWithinFolder, makeGalleryRebase, rebaseSidecarText } from '../domain/gallery-paths.ts';

describe('gallery.move clear', () => {
  it('leaves a file whose copy differs and counts it', async () => {
    const t = setup();
    const relocate = t.store.relocate.bind(t.store);
    t.store.relocate = (relocation) => {
      t.files.put(`${NEW}\\fern\\t\\b.png`, 'changed after the copy');
      return relocate(relocation);
    };

    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status()).toMatchObject({ state: 'done', stayed: 1 });
    expect(t.files.read(`${OLD}\\fern\\t\\b.png`)).toBe('png-b!');
    expect(t.files.read(`${OLD}\\fern\\t\\a.png`)).toBeUndefined();
    // the journal stays only for a clear that failed, not for one that left a file it could not prove
    expect(t.journal.entry).toBeUndefined();
  });

  it('keeps a file a row still names', async () => {
    const t = setup();
    t.store.named = [`${OLD}\\fern\\t\\b.png`];

    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status()).toMatchObject({ state: 'done', stayed: 1 });
    expect(t.files.read(`${OLD}\\fern\\t\\b.png`)).toBe('png-b!');
    expect(t.disk.removed).not.toContain(`${OLD}\\fern\\t\\b.png`);
  });

  it('keeps a loose file the move did not copy, even when the new folder holds an equal one', async () => {
    const t = setup({ extra: { [`${OLD}\\notes.txt`]: 'mine', [`${NEW}\\notes.txt`]: 'mine' } });

    await t.gallery.move({ to: NEW });
    await t.finished();

    // outside the moved roots: never walked, so not counted either
    expect(t.gallery.status()).toMatchObject({ state: 'done', files: 4, stayed: 0 });
    expect(t.files.read(`${OLD}\\notes.txt`)).toBe('mine');
    expect(t.disk.removed).toHaveLength(4);
  });

  it('a link outside the moved roots leaves the clear free', async () => {
    const t = setup({
      extra: { [`${OLD}\\links\\his.png`]: 'his', [`${NEW}\\links\\his.png`]: 'his' },
    });
    const scan = t.files.scan.bind(t.files);
    const scanned: string[] = [];
    t.files.scan = (root, signal) => {
      scanned.push(root);
      // the old folder's own walk would meet the link and refuse
      return isWithinFolder(`${OLD}\\links`, root)
        ? Promise.reject(new Error(`${root} holds a link`))
        : scan(root, signal);
    };

    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status()).toMatchObject({ state: 'done', files: 4, stayed: 0 });
    expect(t.failures).toEqual([]);
    expect(t.files.read(`${OLD}\\fern\\t\\a.png`)).toBeUndefined();
    expect(t.files.read(`${OLD}\\links\\his.png`)).toBe('his');
    expect(scanned.some((root) => isWithinFolder(`${OLD}\\links`, root))).toBe(false);
    expect(t.journal.entry).toBeUndefined();
  });

  it('counts what is left, keeps the journal and still ends done when the clear fails', async () => {
    const t = setup();
    t.disk.remove = () => Promise.reject(new Error('the file is locked'));

    await t.gallery.move({ to: NEW });
    await t.finished();

    expect(t.gallery.status()).toMatchObject({ state: 'done', stayed: 4 });
    expect(t.journal.entry).toMatchObject({ kind: 'gallery', from: OLD, to: NEW });
    expect(t.failures).toHaveLength(1);
    expect(t.store.calls).toHaveLength(1);
    expect(t.queue.released).toBe(1);
  });

  it('refuses a move while the old folder is cleared', async () => {
    const t = setup();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const remove = t.disk.remove.bind(t.disk);
    t.disk.remove = async (path) => {
      await gate;
      await remove(path);
    };

    await t.gallery.move({ to: NEW });
    await settle();
    expect(t.gallery.status()).toMatchObject({ state: 'moving', phase: 'clearing' });
    await expect(t.gallery.move({ from: NEW, to: OLD })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'running' },
    });
    expect(() => t.gallery.guard(() => 'write')).toThrow(
      expect.objectContaining({ code: 'CONFLICT', details: { reason: 'moving' } }) as Error,
    );
    open();
    await t.finished();
    expect(t.gallery.status()).toMatchObject({ state: 'done', stayed: 0 });
  });

  it('deletes nothing when the copy fails or the gallery changed under it', async () => {
    const failed = setup();
    failed.files.failOn = 'b.png';
    await failed.gallery.move({ to: NEW });
    await failed.finished();
    expect(failed.gallery.status().state).toBe('failed');
    expect(failed.disk.removed).toEqual([]);
    expect(failed.journal.entry).toBeUndefined();

    const changed = setup();
    const copy = changed.files.copy.bind(changed.files);
    changed.files.copy = (source, target, options) => {
      changed.files.put(`${OLD}\\fern\\t\\late.png`, 'new frame');
      return copy(source, target, options);
    };
    await changed.gallery.move({ to: NEW });
    await changed.finished();
    expect(changed.gallery.status()).toMatchObject({ state: 'failed', cause: 'changed' });
    expect(changed.disk.removed).toEqual([]);

    const rows = setup();
    rows.store.failWith = new Error('database is locked');
    await rows.gallery.move({ to: NEW });
    await rows.finished();
    expect(rows.gallery.status().state).toBe('failed');
    expect(rows.disk.removed).toEqual([]);
  });
});

describe('gallery.move resume', () => {
  const entry = { kind: 'gallery', from: OLD, to: NEW, phase: 'switched' } as const;

  it('finishes the clear and ends the entry when no project root lies in the old folder', async () => {
    const rebase = makeGalleryRebase(OLD, NEW);
    const t = setup({
      journal: entry,
      projects: [project('fern', `${NEW}\\fern`), project('side', `${NEW}\\side`)],
      extra: {
        [`${NEW}\\fern\\t\\a.png`]: 'png-a',
        [`${NEW}\\fern\\t\\a.json`]: rebaseSidecarText(sidecar(`${OLD}\\fern\\t\\a.png`), rebase),
        [`${NEW}\\fern\\t\\b.png`]: 'png-b!',
        [`${OLD}\\loose.txt`]: 'never copied',
      },
    });

    await t.gallery.resume(entry);

    expect(t.files.read(`${OLD}\\fern\\t\\a.png`)).toBeUndefined();
    expect(t.files.read(`${OLD}\\fern\\t\\a.json`)).toBeUndefined();
    expect(t.files.read(`${OLD}\\fern\\t\\b.png`)).toBeUndefined();
    // no twin at the new folder: it stays
    expect(t.files.read(`${OLD}\\side\\_refs\\r.png`)).toBe('ref');
    expect(t.files.read(`${OLD}\\loose.txt`)).toBe('never copied');
    expect(t.journal.entry).toBeUndefined();
  });

  it('keeps a loose file at a restart even with a twin in to', async () => {
    const t = setup({
      journal: entry,
      projects: [project('fern', `${NEW}\\fern`), project('side', `${NEW}\\side`)],
      extra: {
        [`${NEW}\\fern\\t\\b.png`]: 'png-b!',
        [`${OLD}\\notes.txt`]: 'mine',
        [`${NEW}\\notes.txt`]: 'mine',
        [`${OLD}\\other\\x.png`]: 'x',
        [`${NEW}\\other\\x.png`]: 'x',
      },
    });

    await t.gallery.resume(entry);

    expect(t.files.read(`${OLD}\\fern\\t\\b.png`)).toBeUndefined();
    expect(t.files.read(`${OLD}\\notes.txt`)).toBe('mine');
    expect(t.files.read(`${OLD}\\other\\x.png`)).toBe('x');
    expect(t.journal.entry).toBeUndefined();
  });

  it('holds the gallery while a restart clears the old folder', async () => {
    const t = setup({
      journal: entry,
      projects: [project('fern', `${NEW}\\fern`), project('side', `${NEW}\\side`)],
      extra: { [`${NEW}\\fern\\t\\b.png`]: 'png-b!' },
    });
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const remove = t.disk.remove.bind(t.disk);
    t.disk.remove = async (path) => {
      await gate;
      await remove(path);
    };

    const resumed = t.gallery.resume(entry);
    await settle();
    // a project put back into the old folder now would lose its files to the clear
    expect(() => t.gallery.guard(() => 'write')).toThrow(
      expect.objectContaining({ code: 'CONFLICT', details: { reason: 'moving' } }) as Error,
    );
    await expect(t.gallery.move({ from: NEW, to: OLD })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'running' },
    });
    open();
    await resumed;
    expect(t.gallery.guard(() => 'write')).toBe('write');
  });

  it('deletes nothing and ends the entry while a project root still lies in the old folder', async () => {
    const t = setup({
      journal: entry,
      extra: { [`${NEW}\\fern\\t\\b.png`]: 'png-b!' },
    });

    await t.gallery.resume(entry);

    expect(t.disk.removed).toEqual([]);
    expect(t.files.read(`${OLD}\\fern\\t\\b.png`)).toBe('png-b!');
    expect(t.journal.entry).toBeUndefined();
  });
});
