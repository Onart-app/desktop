import { describe, expect, it } from 'vitest';

import { f, w } from '../../shared/i18n/index.ts';
import { cellsOf, exportFoot, galleryFacts, galleryLine, importFoot } from './transfer-view.ts';

import type { TransferState } from './transfer-view.ts';
import type { TransferStatus, TransferWorkspace } from '@onart/contracts';

const FILE = { win: 'D:\\Move\\Onart-gallery.zip', wsl: '/mnt/d/Move/Onart-gallery.zip' };
const GB = 1024 ** 3;

const space = (id: string, frames: number, bytes: number): TransferWorkspace => ({
  id: id as TransferWorkspace['id'],
  name: id,
  icon: null,
  color: null,
  frames,
  bytes,
});

const resting: TransferState = {
  settingsLine: { kind: 'none' },
  galleryFacts: [],
  galleryLine: { kind: 'none' },
  running: false,
  blocked: null,
};

describe('a running transfer', () => {
  const running = (bytesDone: number, bytes: number): TransferStatus => ({
    state: 'running',
    act: 'export',
    file: FILE,
    bytes,
    bytesDone,
  });

  it('says 99 % at 99.6 %, as every progress floors', () => {
    const line = galleryLine(running(996, 1000));
    expect(line).toMatchObject({ kind: 'progress', percent: f().percent(99) });
  });

  it('says 100 % only when all has come, and no percent while the total is unknown', () => {
    expect(galleryLine(running(1000, 1000))).toMatchObject({ percent: f().percent(100) });
    expect(galleryLine(running(0, 0))).toMatchObject({ value: null, percent: '' });
  });
});

describe('the two cells', () => {
  it('stand idle with their acts free', () => {
    const [settings, gallery] = cellsOf(resting);
    expect(settings).toMatchObject({ key: 'settings', running: false, blocked: null });
    expect(gallery).toMatchObject({ key: 'gallery', running: false, blocked: null });
    expect(gallery.facts).toEqual([w().web.features.transfer.ask.galleryHint]);
  });

  it("disable the settings acts with the reason while the gallery's export runs", () => {
    const [settings, gallery] = cellsOf({ ...resting, running: true });
    expect(gallery.running).toBe(true);
    expect(settings.blocked).toBe(w().web.features.transfer.refused.running);
    expect(settings.running).toBe(false);
  });

  it("carry the gallery's own reason (a folder move) on the gallery's acts only", () => {
    const [settings, gallery] = cellsOf({ ...resting, blocked: 'moving' });
    expect(gallery.blocked).toBe('moving');
    expect(settings.blocked).toBeNull();
  });
});

describe("the transfer's disk sums", () => {
  const spaces = [space('a', 2, 3 * GB), space('b', 3, 1.2 * GB)];

  it("add the gallery's workspaces through the storage view's sum", () => {
    expect(galleryFacts({ workspaces: spaces })).toEqual([
      w().web.features.transfer.gallery.workspaces(2),
      w().web.features.transfer.gallery.frames(5),
      f().gb(4.2 * GB),
    ]);
  });

  it('add the ticked workspaces of an export and of an import, and tell a short drive', () => {
    const ticked = new Set(['b']);
    expect(exportFoot(spaces, ticked)?.at(-1)).toBe(f().gb(1.2 * GB));
    const preview = { workspaces: spaces, drive: 'D:', freeBytes: GB } as never;
    expect(importFoot(preview, ticked)).toMatchObject({ short: true });
    expect(
      importFoot({ ...(preview as object), freeBytes: 2 * GB } as never, ticked),
    ).toMatchObject({
      short: false,
    });
  });
});
