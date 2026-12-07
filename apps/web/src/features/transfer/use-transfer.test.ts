import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../../shared/ui/index.ts';
import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { askReady } from './transfer-ask.ts';
import { galleryLine } from './transfer-view.ts';
import { useTransfer } from './use-transfer.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { WorkspaceId } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
  Reflect.deleteProperty(window, 'onartShell');
});

const FILE = { win: 'D:\\Move\\Onart-gallery.zip', wsl: '/mnt/d/Move/Onart-gallery.zip' };
const spaces = [
  { id: 'wsp_one', name: 'Harbour', icon: null, color: null, frames: 2, bytes: 100 },
  { id: 'wsp_two', name: 'Logos', icon: null, color: 'teal', frames: 1, bytes: 50 },
];
const running = { state: 'running', act: 'import', file: FILE, bytes: 150, bytesDone: 0 };

/** The fake studio's client with the `transfer` group answered by `calls`. */
function withTransfer(calls: Record<string, unknown>): StudioClient {
  const base = makeFakeStudio().client as unknown as Record<string, unknown>;
  const transfer = {
    status: () => Promise.resolve({ state: 'idle' }),
    galleryContents: () => Promise.resolve({ workspaces: spaces }),
    ...calls,
  };
  return { ...base, transfer } as unknown as StudioClient;
}

/** A shell whose dialogs answer `file` and `folder`; the page sees a bridge with both. */
function installDialogs(file: string | null, folder: string | null): void {
  Reflect.set(window, 'onartShell', {
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: () => Promise.resolve(folder),
    pickFile: () => Promise.resolve(file),
  });
}

describe('«Перенести на інший ПК»', () => {
  it('reads the picked file before it asks, and adds only the workspaces left ticked', async () => {
    installDialogs(FILE.win, null);
    const previewGallery = vi.fn(() =>
      Promise.resolve({
        manifest: {
          format: 'onart-gallery',
          version: 1,
          createdAt: 'x',
          app: '1',
          pc: 'STUDIO',
          workspaces: spaces,
          frames: 3,
          bytes: 150,
        },
        workspaces: spaces.map((one) => ({ ...one, nameTaken: one.name === 'Harbour' })),
        drive: 'D:',
        freeBytes: 10_000,
      }),
    );
    const importGallery = vi.fn(() => Promise.resolve(running));
    const mounted = mountHooks(withTransfer({ previewGallery, importGallery }), () =>
      useTransfer(),
    );
    opened.push(mounted);
    const button = document.createElement('button');

    await mounted.api.pressImport('import-gallery', button);
    expect(previewGallery).toHaveBeenCalledWith({ file: FILE.win });
    const ask = mounted.api.ask.value;
    expect(ask?.ticked.size).toBe(2);
    ask?.ticked.delete('wsp_two');

    await mounted.api.confirm();
    expect(importGallery).toHaveBeenCalledWith({ file: FILE.win, workspaces: ['wsp_one'] });
    expect(mounted.api.ask.value).toBeNull();
  });

  it('writes a gallery to the folder the app’s dialog picked, every workspace when all are ticked, and stops the run on «Зупинити»', async () => {
    installDialogs(null, 'D:\\Move');
    const exportGallery = vi.fn(() => Promise.resolve({ ...running, act: 'export' }));
    const cancel = vi.fn(() => Promise.resolve({ state: 'idle' }));
    const mounted = mountHooks(withTransfer({ exportGallery, cancel }), () => useTransfer());
    opened.push(mounted);

    await mounted.api.pressExport('export-gallery', document.createElement('button'));
    await until(() => {
      expect(mounted.api.ask.value?.ticked.size).toBe(2);
    });
    await mounted.api.confirm();
    expect(exportGallery).toHaveBeenCalledWith({ folder: 'D:\\Move' });

    await mounted.api.stop();
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('keeps a cancelled folder dialog from writing anything', async () => {
    installDialogs(null, null);
    const exportSettings = vi.fn();
    const mounted = mountHooks(withTransfer({ exportSettings }), () => useTransfer());
    opened.push(mounted);

    await mounted.api.pressExport('export-settings', document.createElement('button'));
    await mounted.api.confirm();
    expect(exportSettings).not.toHaveBeenCalled();
  });
});

describe('what the block says and allows', () => {
  it('says how far a running act is, and why one ended badly or well', () => {
    expect(
      galleryLine({ state: 'running', act: 'export', file: FILE, bytes: 200, bytesDone: 50 }),
    ).toMatchObject({
      kind: 'progress',
      value: 0.25,
    });
    expect(
      galleryLine({ state: 'failed', act: 'import', file: FILE, reason: 'no room', cause: 'room' })
        .kind,
    ).toBe('failed');
    const ended = galleryLine({
      state: 'done',
      act: 'export',
      file: FILE,
      bytes: 100,
      frames: 3,
      workspaces: 1,
      skipped: 2,
    });
    expect(ended.kind === 'done' && ended.text.includes(FILE.win)).toBe(true);
  });

  it('lets an act start only with a path a browser tab can send, a workspace ticked and room for them', () => {
    const base = {
      anchor: document.createElement('button'),
      secrets: false,
      folder: '',
      file: '',
      settings: null,
      gallery: null,
      ticked: new Set<WorkspaceId>(),
      busy: false,
    };
    expect(askReady({ ...base, kind: 'export-settings' }, true)).toBe(true);
    expect(askReady({ ...base, kind: 'export-settings', folder: 'not a path' }, true)).toBe(false);
    expect(askReady({ ...base, kind: 'export-gallery' }, false)).toBe(false);
    expect(askReady({ ...base, kind: 'import-settings', file: 'D:\\Move\\a.zip' }, true)).toBe(
      true,
    );
    expect(askReady({ ...base, kind: 'import-settings', file: 'a.zip' }, true)).toBe(false);
  });
});
