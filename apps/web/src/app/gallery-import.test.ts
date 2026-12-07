import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { click, need, stubScrollArea, tilesOf } from './gallery-harness.ts';
import {
  fileDrag,
  imports,
  openGallery,
  paste,
  pick,
  picture,
  removeFileDialog,
  stubFileDialog,
  toastText,
} from './gallery-import-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';
import { until } from '../testing/until.ts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
  stubFileDialog();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  removeFileDialog();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

const open = (frames: Frame[] = [], path?: (project: string) => string) =>
  openGallery(mounted, makeFakeGallery(), frames, path);

describe('a file drag over the gallery', () => {
  it('a drop of files on the overlay imports them', async () => {
    const { gallery, root } = await open([fakeFrame()]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    const file = picture('drop.png');
    window.dispatchEvent(fileDrag('dragenter', [file]));
    const target = await until(() => {
      return need(root, '.c-gallery__zone .c-drop-zone__target');
    });
    target.dispatchEvent(fileDrag('drop', [file]));
    await until(() => {
      expect(imports(gallery)).toEqual([['drop.png']]);
    });
  });

  it('refuses a dropped PDF with a word instead of ignoring it', async () => {
    const { gallery, root } = await open([fakeFrame()]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    const pdf = new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' });
    window.dispatchEvent(fileDrag('dragenter', [pdf]));
    const target = await until(() => {
      return need(root, '.c-gallery__zone .c-drop-zone__target');
    });
    target.dispatchEvent(fileDrag('drop', [pdf]));
    await until(() => {
      expect(toastText()).toContain(w().web.shared.lib.imageFiles.miss.format);
    });
    expect(imports(gallery)).toEqual([]);
  });
});

describe('Ctrl+V', () => {
  it('imports the pictures on the clipboard under a name made of the time', async () => {
    const { gallery, root } = await open([fakeFrame()]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    const event = paste([picture('image.png')]);
    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(gallery.calls.import).toHaveLength(1);
    });
    expect(gallery.calls.import[0]?.names[0]).toMatch(/^paste-\d{8}-\d{6}\.png$/);
  });

  it('leaves a clipboard with no picture alone', async () => {
    const { gallery, root } = await open([fakeFrame()]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    const event = paste([]);
    expect(event.defaultPrevented).toBe(false);
    expect(gallery.calls.import).toEqual([]);
  });

  it('is the field’s own paste in the prompt, and a dialog’s in the preview', async () => {
    const { gallery, root } = await open([fakeFrame()]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    const field = document.createElement('textarea');
    document.body.append(field);
    expect(paste([picture('a.png')], field).defaultPrevented).toBe(false);
    field.remove();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    expect(paste([picture('a.png')], dialog).defaultPrevented).toBe(false);
    dialog.remove();
    expect(gallery.calls.import).toEqual([]);
  });

  it('asks for a project in «Обране» and imports nothing', async () => {
    const { gallery, root } = await open([fakeFrame()], () => '/favorites');
    await until(() => {
      expect(root.querySelector('.c-gallery-toolbar')?.textContent).toContain(
        w().web.entities.project.favorites,
      );
    });
    paste([picture('a.png')]);
    await until(() => {
      expect(toastText()).toContain(w().web.shared.lib.engineWords.noProject);
    });
    expect(gallery.calls.import).toEqual([]);
  });
});

describe('after an import', () => {
  it('selects the file that was there already and says so', async () => {
    const { gallery, root, frames } = await open([fakeFrame()]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    const file = picture('twin.png', 'image/png', 99);
    click(need(root, '[data-add-door]'));
    pick([file]);
    await until(() => {
      expect(toastText()).toContain(w().web.features.frameImport.frameAdded);
    });
    clearToasts();
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    click(need(root, '[data-add-door]'));
    pick([file]);
    await until(() => {
      expect(toastText()).toContain(w().web.features.frameImport.alreadyInCollection);
    });
    const twin = gallery.frames.find((frame) => frame.origin === 'imported');
    expect(frames.selected).toEqual([twin?.id]);
    expect(gallery.frames.filter((frame) => frame.origin === 'imported')).toHaveLength(1);
  });

  it('undoes an import by sending the added frames to the trash', async () => {
    const { gallery, root } = await open([fakeFrame()]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    click(need(root, '[data-add-door]'));
    pick([picture('a.png', 'image/png', 11), picture('b.png', 'image/png', 12)]);
    await until(() => {
      expect(toastText()).toContain(w().web.features.frameImport.framesAdded(2));
    });
    const added = gallery.frames.filter((frame) => frame.origin === 'imported').map((f) => f.id);
    click(need(document, '.c-toast-host button'));
    await until(() => {
      expect(gallery.calls.trash.map((ids) => [...ids].sort())).toEqual([[...added].sort()]);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
  });
});
