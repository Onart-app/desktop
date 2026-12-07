import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, fakeImported, makeFakeGallery } from '../testing/fake-gallery.ts';
import { mountGallery, press, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';
import { until } from '../testing/until.ts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** One `ClipboardItem` as the page built it: its types, each a promise of a blob. */
interface Item {
  data: Record<string, Promise<Blob>>;
}

/** A page that can put a picture on the clipboard: a secure context, `ClipboardItem`, `clipboard.write` and `writeText`. */
function stubClipboard(options: { fail?: boolean } = {}) {
  const written: Item[][] = [];
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal(
    'ClipboardItem',
    class {
      readonly data: Record<string, Promise<Blob>>;
      constructor(data: Record<string, Promise<Blob>>) {
        this.data = data;
      }
    },
  );
  vi.stubGlobal('navigator', {
    clipboard: {
      write: (items: Item[]) => {
        written.push(items);
        return options.fail === true ? Promise.reject(new Error('denied')) : Promise.resolve();
      },
      writeText,
    },
  });
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      urls.push(url);
      return Promise.resolve(new Response(new Blob(['png-bytes'], { type: 'image/png' })));
    }),
  );
  return { written, writeText, urls };
}

async function setup(frames: Frame[]) {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = frames.map((frame) => ({ ...frame, projectId: project }) as Frame);
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(frames.length);
  });
  return { gallery, ...one };
}

const hover = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('mouseenter'));
};

describe('Ctrl+C on a tile', () => {
  it('calls clipboard.write at once with the PNG of the frame as a promise', async () => {
    const clipboard = stubClipboard();
    const { gallery, root } = await setup([fakeFrame(), fakeFrame()]);
    const frame = gallery.at(0);
    hover(tileOf(root, frame));

    const event = new KeyboardEvent('keydown', {
      code: 'KeyC',
      key: 'c',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    // synchronously, in the key's own task: the user activation outlives the fetch
    expect(clipboard.written).toHaveLength(1);
    expect(event.defaultPrevented).toBe(true);
    expect(clipboard.urls).toEqual([`/files/${frame.id}?format=png`]);
    await clipboard.written[0]?.[0]?.data['image/png'];
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('leaves the key to the browser over selected text and over several selected frames', async () => {
    const clipboard = stubClipboard();
    const { gallery, root, frames } = await setup([fakeFrame(), fakeFrame()]);
    hover(tileOf(root, gallery.at(0)));
    vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'some text' } as Selection);
    const text = new KeyboardEvent('keydown', { code: 'KeyC', ctrlKey: true, cancelable: true });
    window.dispatchEvent(text);
    expect(text.defaultPrevented).toBe(false);
    vi.restoreAllMocks();

    frames.select([gallery.at(0).id, gallery.at(1).id]);
    const crowd = new KeyboardEvent('keydown', { code: 'KeyC', ctrlKey: true, cancelable: true });
    window.dispatchEvent(crowd);
    expect(crowd.defaultPrevented).toBe(false);
    expect(clipboard.written).toEqual([]);
  });
});

describe('Ctrl+Shift+C', () => {
  it('is taken and does nothing on an uploaded picture (in Edge it would open the DevTools picker)', async () => {
    const clipboard = stubClipboard();
    const { gallery, root } = await setup([fakeImported()]);
    hover(tileOf(root, gallery.at(0)));
    const event = new KeyboardEvent('keydown', {
      code: 'KeyC',
      key: 'C',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(clipboard.writeText).not.toHaveBeenCalled();
    expect(clipboard.written).toEqual([]);
  });

  it('still copies the picture of an uploaded frame on Ctrl+C, as a PNG whatever it is stored as', async () => {
    const clipboard = stubClipboard();
    const { gallery, root } = await setup([fakeImported()]);
    hover(tileOf(root, gallery.at(0)));
    press('KeyC', { ctrlKey: true });
    expect(clipboard.urls).toEqual([`/files/${gallery.at(0).id}?format=png`]);
  });
});
