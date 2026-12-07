import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadPreviewImage } from './preview-image.ts';

/** An `Image` whose `decode` settles as the test says. */
class FakeImage {
  static decode: () => Promise<void> = () => Promise.resolve();
  src = '';
  decode(): Promise<void> {
    return FakeImage.decode();
  }
}

let revoke = vi.fn();

const stub = (answer: Response | Error): void => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer))),
  );
  vi.stubGlobal('Image', FakeImage);
  URL.createObjectURL = vi.fn(() => 'blob:preview-1');
  revoke = vi.fn();
  URL.revokeObjectURL = revoke;
};

afterEach(() => {
  vi.unstubAllGlobals();
  FakeImage.decode = () => Promise.resolve();
});

describe('loadPreviewImage', () => {
  it('returns an object URL of the decoded picture', async () => {
    stub(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));

    expect(await loadPreviewImage('/jobs/job_0123456789/preview?rev=1')).toBe('blob:preview-1');
    expect(fetch).toHaveBeenCalledWith('/jobs/job_0123456789/preview?rev=1', {});
    expect(revoke).not.toHaveBeenCalled();
  });

  it('is null for an answer that is not a picture: a 204, a 404, a network error', async () => {
    stub(new Response(null, { status: 204 }));
    expect(await loadPreviewImage('/x')).toBeNull();

    stub(new Response('{}', { status: 404 }));
    expect(await loadPreviewImage('/x')).toBeNull();

    stub(new TypeError('network'));
    expect(await loadPreviewImage('/x')).toBeNull();
  });

  it('is null, and lets the object URL go, when the bytes do not decode', async () => {
    stub(new Response(new Uint8Array([1]), { status: 200 }));
    FakeImage.decode = () => Promise.reject(new Error('EncodingError'));

    expect(await loadPreviewImage('/x')).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:preview-1');
  });

  it('is null, and lets the object URL go, when it was aborted while decoding', async () => {
    stub(new Response(new Uint8Array([1]), { status: 200 }));
    const controller = new AbortController();
    FakeImage.decode = () => {
      controller.abort();
      return Promise.resolve();
    };

    expect(await loadPreviewImage('/x', controller.signal)).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:preview-1');
  });
});
