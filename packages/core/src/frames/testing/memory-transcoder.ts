import { AppError } from '@onart/contracts';

import type { ImageTranscoder } from '../application/ports.ts';

/** An in-memory `ImageTranscoder` over a fake disk: `read` gives a file's bytes, `transcode` records its input. */
interface MemoryTranscoder extends ImageTranscoder {
  /** Every `transcode` asked, in order. */
  readonly transcodes: Parameters<ImageTranscoder['transcode']>[0][];
}

/**
 * Builds a `MemoryTranscoder` over a fake `disk` (`makeMemoryFrameFiles().disk`): `read` is `NOT_FOUND` (details.path) for a
 * file that is not there or holds no bytes; `transcode` answers the text `<format>:<longSide>` (never the source's bytes).
 */
export const makeMemoryTranscoder = (files: {
  readonly disk: ReadonlyMap<string, { readonly bytes?: Uint8Array }>;
}): MemoryTranscoder => {
  const transcodes: MemoryTranscoder['transcodes'] = [];
  return {
    transcodes,
    read: (source) =>
      Promise.try(() => {
        const bytes = files.disk.get(source)?.bytes;
        if (bytes === undefined) {
          throw new AppError('NOT_FOUND', `No file ${source}`, { details: { path: source } });
        }
        return bytes;
      }),
    transcode: (input) => {
      transcodes.push(input);
      return Promise.resolve(
        new TextEncoder().encode(`${input.format}:${String(input.longSide ?? 'full')}`),
      );
    },
  };
};
