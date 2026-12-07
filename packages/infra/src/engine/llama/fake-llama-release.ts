import { createHash } from 'node:crypto';
import { makeZip } from '../../template-catalog/make-zip.ts';

import type { LlamaPin } from '../install/engine-pins.ts';

/** What a fake release's download does: serves the zips, holds a body half-way until the caller leaves, answers with other bytes, or cannot be reached. */
export type FakeReleaseMode = 'ok' | 'hold' | 'supply' | 'network';

/** A fake llama.cpp release: the pin that names its zips, and the `fetch` that serves them. */
export interface FakeLlamaRelease {
  readonly pin: LlamaPin;
  readonly fetch: typeof fetch;
  /** The zips by file name. */
  readonly zips: ReadonlyMap<string, Buffer>;
}

/**
 * A fake llama.cpp release of build `build`: two zips (the server with its library, the runtime) whose `llama-server.exe` holds the
 * build number as text (the world's and the tests' stand-in for `--version`), the pin that names them with their real sha256 and
 * size, and a `fetch` whose answer follows `mode()` at each request.
 */
export const makeFakeLlamaRelease = (
  build: number,
  mode: () => FakeReleaseMode = () => 'ok',
  /** Zeros added to each zip so a download has a size to show progress of (none by default). */
  padBytes = 0,
): FakeLlamaRelease => {
  // each zip pads under a name of its own: two zips that name one file are refused
  const filler = (name: string) => (padBytes === 0 ? {} : { [name]: Buffer.alloc(padBytes) });
  // the pads are stored as they are, the rest is deflated: the reader meets both
  const zipOf = (files: Record<string, string | Uint8Array>) =>
    Buffer.from(makeZip(files, ['pad-server.bin', 'pad-cudart.bin']));
  const zips = new Map<string, Buffer>([
    [
      `llama-b${String(build)}-bin-win-cuda-12.4-x64.zip`,
      zipOf({ 'llama-server.exe': String(build), 'ggml.dll': 'ggml', ...filler('pad-server.bin') }),
    ],
    [
      'cudart-llama-bin-win-cuda-12.4-x64.zip',
      zipOf({ 'cudart64_12.dll': 'cudart', ...filler('pad-cudart.bin') }),
    ],
  ]);
  const pin: LlamaPin = {
    build,
    assets: [...zips].map(([name, bytes]) => ({
      name,
      url: `https://llama.test/${name}`,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.length,
    })),
  };
  const serve: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const name = url.split('/').at(-1) ?? '';
    const bytes = zips.get(name);
    const how = mode();
    if (how === 'network') {
      return Promise.reject(new TypeError('fetch failed'));
    }
    if (bytes === undefined) {
      return Promise.resolve(new Response('not found', { status: 404 }));
    }
    if (how === 'hold') {
      const signal = init?.signal;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(bytes.subarray(0, Math.floor(bytes.length / 2))));
          signal?.addEventListener('abort', () => {
            controller.error(new Error('the download was aborted'));
          });
        },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    }
    const sent = how === 'supply' ? Buffer.from(bytes) : bytes;
    if (how === 'supply') {
      sent[sent.length - 30] = (sent[sent.length - 30] ?? 0) ^ 0xff; // a byte of the data differs: the size stands, the sha256 does not
    }
    return Promise.resolve(new Response(new Uint8Array(sent), { status: 200 }));
  };
  return { pin, fetch: serve, zips };
};
