import { describe, expect, it, vi } from 'vitest';

import { formatOfName, saveFrameAs } from './save-frame.ts';

import type { SaveDeps } from './save-frame.ts';
import type { FrameId } from '@onart/contracts';

const frame = {
  id: 'frm_0000000001' as FrameId,
  files: {
    image: { win: 'E:\\out\\fox_qwen21_s4242.png', wsl: '/mnt/e/out/fox_qwen21_s4242.png' },
    sidecar: { win: 'E:\\out\\fox_qwen21_s4242.json', wsl: '/mnt/e/out/fox_qwen21_s4242.json' },
  },
} as const;

/** A save dialog that "picks" `name`, and a file that records what is written to it. */
const dialog = (name: string) => {
  const written: Blob[] = [];
  const close = vi.fn(() => Promise.resolve());
  const picker = vi.fn(() =>
    Promise.resolve({
      name,
      createWritable: () =>
        Promise.resolve({
          write: (data: Blob) => {
            written.push(data);
            return Promise.resolve();
          },
          close,
        }),
    }),
  );
  return { picker, written, close };
};

const served = (ok = true, status = 200): SaveDeps['fetch'] =>
  vi.fn(() => Promise.resolve({ ok, status, blob: () => Promise.resolve(new Blob(['bytes'])) }));

describe('formatOfName', () => {
  it('reads the format from the extension, PNG when unknown', () => {
    expect(formatOfName('a.jpg')).toBe('jpeg');
    expect(formatOfName('A.JPEG')).toBe('jpeg');
    expect(formatOfName('a.webp')).toBe('webp');
    expect(formatOfName('a.png')).toBe('png');
    expect(formatOfName('a')).toBe('png');
  });
});

describe('saveFrameAs', () => {
  it('offers the frame name and the three formats in the dialog', async () => {
    const { picker } = dialog('fox.png');
    await saveFrameAs(frame, { picker, fetch: served(), download: vi.fn() });
    const options = (
      picker.mock.calls[0] as unknown as [Parameters<NonNullable<SaveDeps['picker']>>[0]]
    )[0];
    expect(options.suggestedName).toBe('fox_qwen21_s4242.png');
    expect(options.types.map((type) => Object.keys(type.accept)[0])).toEqual([
      'image/png',
      'image/jpeg',
      'image/webp',
    ]);
  });

  it('writes the file in the format of the chosen name', async () => {
    const { picker, written, close } = dialog('fox.webp');
    const fetch = served();
    await expect(saveFrameAs(frame, { picker, fetch, download: vi.fn() })).resolves.toBe('saved');
    expect(fetch).toHaveBeenCalledWith('/files/frm_0000000001?format=webp&download=1');
    expect(written).toHaveLength(1);
    expect(close).toHaveBeenCalled();
  });

  it('is cancelled, not failed, when the dialog is closed', async () => {
    const picker = vi.fn(() => Promise.reject(new DOMException('closed', 'AbortError')));
    const fetch = served();
    await expect(saveFrameAs(frame, { picker, fetch, download: vi.fn() })).resolves.toBe(
      'cancelled',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fails when the studio does not serve the file', async () => {
    const { picker, written } = dialog('fox.png');
    await expect(
      saveFrameAs(frame, { picker, fetch: served(false, 404), download: vi.fn() }),
    ).rejects.toThrow('404');
    expect(written).toHaveLength(0);
  });

  it('downloads the PNG through a link where there is no save dialog', async () => {
    const download = vi.fn();
    await expect(
      saveFrameAs(frame, { picker: undefined, fetch: served(), download }),
    ).resolves.toBe('downloaded');
    expect(download).toHaveBeenCalledWith(
      '/files/frm_0000000001?format=png&download=1',
      'fox_qwen21_s4242.png',
    );
  });
});

describe('saveFrameAs of an uploaded picture', () => {
  const photo = {
    id: 'frm_0000000002' as FrameId,
    origin: 'imported',
    files: {
      image: { win: 'E:\\out\\IMG_2041.jpg', wsl: '/mnt/e/out/IMG_2041.jpg' },
      sidecar: { win: 'E:\\out\\IMG_2041.json', wsl: '/mnt/e/out/IMG_2041.json' },
    },
  } as const;

  it('offers the stored format first, under its own name, and plain «PNG» without metadata', async () => {
    const { picker } = dialog('IMG_2041.jpg');
    await saveFrameAs(photo, { picker, fetch: served(), download: vi.fn() });
    const options = (
      picker.mock.calls[0] as unknown as [Parameters<NonNullable<SaveDeps['picker']>>[0]]
    )[0];
    expect(options.suggestedName).toBe('IMG_2041.jpg');
    expect(options.types.map((type) => Object.keys(type.accept)[0])).toEqual([
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
    expect(options.types.find((type) => 'image/png' in type.accept)?.description).toBe('PNG');
  });

  it('keeps the stored format for a name with no known extension', async () => {
    const { picker } = dialog('copy');
    const fetch = served();
    await saveFrameAs(photo, { picker, fetch, download: vi.fn() });
    expect(fetch).toHaveBeenCalledWith('/files/frm_0000000002?format=jpeg&download=1');
  });

  it('downloads the stored format through a link where there is no save dialog', async () => {
    const download = vi.fn();
    await saveFrameAs(photo, { picker: undefined, fetch: served(), download });
    expect(download).toHaveBeenCalledWith(
      '/files/frm_0000000002?format=jpeg&download=1',
      'IMG_2041.jpg',
    );
  });
});
