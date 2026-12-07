import { afterEach, describe, expect, it, vi } from 'vitest';

import { canCopyImage, canCopyText, copyImage, copyText } from './clipboard.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('copyText', () => {
  it('writes to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await expect(copyText('seed 42')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('seed 42');
  });

  it('answers false when the browser refuses', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('no')) } });
    await expect(copyText('x')).resolves.toBe(false);
  });

  it('answers false where there is no clipboard', async () => {
    vi.stubGlobal('navigator', {});
    await expect(copyText('x')).resolves.toBe(false);
  });
});

/** A `ClipboardItem` stand-in: a constructor that keeps its data, with `extra` static members (`supports`). */
function fakeItem(extra: Record<string, unknown> = {}, record: unknown[] = []): unknown {
  return Object.assign(
    vi.fn(function (this: { data: unknown }, data: unknown) {
      this.data = data;
      record.push(data);
    }),
    extra,
  );
}

/** A page that has everything the picture copy needs; `over` takes some of it away. */
function stubPage(over: { secure?: boolean; write?: unknown; item?: unknown } = {}): void {
  vi.stubGlobal('window', { isSecureContext: over.secure ?? true });
  vi.stubGlobal('navigator', {
    clipboard: { write: over.write ?? vi.fn(() => Promise.resolve()) },
  });
  vi.stubGlobal('ClipboardItem', over.item ?? fakeItem());
}

describe('canCopyImage', () => {
  it('is true on a secure page with a ClipboardItem and clipboard.write', () => {
    stubPage();
    expect(canCopyImage()).toBe(true);
  });

  it('is false on a page that is not a secure context (the phone over http)', () => {
    stubPage({ secure: false });
    expect(canCopyImage()).toBe(false);
  });

  it('is false without ClipboardItem or without clipboard.write', () => {
    stubPage();
    vi.stubGlobal('ClipboardItem', undefined);
    expect(canCopyImage()).toBe(false);
    stubPage({ write: 'nope' });
    expect(canCopyImage()).toBe(false);
    stubPage();
    vi.stubGlobal('navigator', {});
    expect(canCopyImage()).toBe(false);
  });

  it('asks the browser whether it takes PNG when it can tell', () => {
    stubPage({ item: fakeItem({ supports: (type: string) => type !== 'image/png' }) });
    expect(canCopyImage()).toBe(false);
    stubPage({ item: fakeItem({ supports: (type: string) => type === 'image/png' }) });
    expect(canCopyImage()).toBe(true);
  });
});

describe('copyImage', () => {
  it('calls clipboard.write before it awaits anything and hands over the picture as a promise', async () => {
    const order: string[] = [];
    const write = vi.fn(() => {
      order.push('write');
      return Promise.resolve();
    });
    const items: unknown[] = [];
    stubPage({ write, item: fakeItem({}, items) });
    const png = new Blob(['x'], { type: 'image/png' });
    const done = copyImage(() => {
      order.push('blob');
      return Promise.resolve(png);
    });
    // everything before the first await has run already
    expect(order).toEqual(['blob', 'write']);
    await expect(done).resolves.toBe(true);
    const data = items[0] as Record<string, Promise<Blob>>;
    await expect(data['image/png']).resolves.toBe(png);
  });

  it('answers false when the browser refuses or the picture cannot be fetched', async () => {
    stubPage({ write: vi.fn(() => Promise.reject(new Error('denied'))) });
    await expect(copyImage(() => Promise.resolve(new Blob()))).resolves.toBe(false);
    stubPage({
      item: vi.fn(function () {
        throw new Error('no');
      }),
    });
    await expect(copyImage(() => Promise.resolve(new Blob()))).resolves.toBe(false);
  });

  it('does not leave the picture’s own failure unhandled when nothing could take it', async () => {
    stubPage({ write: vi.fn(() => Promise.reject(new Error('denied'))), item: fakeItem() });
    await expect(copyImage(() => Promise.reject(new Error('fetch failed')))).resolves.toBe(false);
  });
});

describe('canCopyText', () => {
  it('is true where the page has a clipboard to write to and false where it has none', () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } });
    expect(canCopyText()).toBe(true);
    vi.stubGlobal('navigator', {});
    expect(canCopyText()).toBe(false);
  });
});
