import { AppError } from '@onart/contracts';

import type { PreviewSize } from './preview.ts';
import type { Frame } from '@onart/contracts';

/** The bytes in front of a container's metadata: its length, big-endian. */
const LENGTH_BYTES = 4;

/** What a session container holds once opened: the metadata text (empty for a ref or a preview) and the picture. */
export interface SessionContainer {
  /** The frame's sidecar document as JSON (the prompt, the parameters, the refs' ids); empty for a ref or a preview. */
  readonly meta: string;
  /** The picture exactly as it was made (a stored frame's bytes are never rewritten). */
  readonly image: Uint8Array;
}

/**
 * Lays a session file out before it is sealed: the metadata's length, the metadata as UTF-8, then the picture. A frame
 * keeps its prompt and settings beside its picture in one file; a ref and a preview have an empty `meta`.
 */
export const pack = (meta: string, image: Uint8Array): Uint8Array => {
  const text = new TextEncoder().encode(meta);
  const out = new Uint8Array(LENGTH_BYTES + text.length + image.length);
  new DataView(out.buffer).setUint32(0, text.length);
  out.set(text, LENGTH_BYTES);
  out.set(image, LENGTH_BYTES + text.length);
  return out;
};

/**
 * Reads what {@link pack} laid out.
 * @throws {AppError} `INTERNAL` for bytes too short for their own metadata length (damaged; a changed sealed file fails its
 * tag before it gets here).
 */
export const unpack = (bytes: Uint8Array): SessionContainer => {
  const length =
    bytes.length < LENGTH_BYTES
      ? Number.POSITIVE_INFINITY
      : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (LENGTH_BYTES + length > bytes.length) {
    throw new AppError('INTERNAL', 'A session file is damaged: its metadata is cut short');
  }
  return {
    meta: new TextDecoder().decode(bytes.subarray(LENGTH_BYTES, LENGTH_BYTES + length)),
    image: bytes.slice(LENGTH_BYTES + length),
  };
};

/** The name of a session frame's sealed preview in `S/previews`: no extension, nothing for a viewer to open. */
export const sessionPreviewName = (frameId: string, size: PreviewSize): string =>
  `${frameId}_${String(size)}`;

/**
 * Whether a frame's row names one file as both its image and its sidecar: the sealed container of a frame of the anonymous
 * session. A path-moving writer holds no project lookup, so it tells a sealed frame by this.
 */
export const isSealedFrame = (frame: Pick<Frame, 'files'>): boolean =>
  frame.files.image.win === frame.files.sidecar.win;
