import { z } from 'zod';

import type { EnginePreview } from '@onart/core';

/**
 * ComfyUI's binary event type for a preview with metadata (`protocol.py` `PREVIEW_IMAGE_WITH_METADATA`),
 * sent only to a client that opened its socket with `supports_preview_metadata`.
 */
const PREVIEW_WITH_METADATA = 4;

/** A preview frame bigger than this is dropped: a 1024 px JPEG is about 200 KB at most, so it is not a preview. */
export const MAX_PREVIEW_FRAME_BYTES = 1024 * 1024;

/** The first message of every socket: tells ComfyUI to tag its previews with the prompt they belong to. */
export const FEATURE_FLAGS_MESSAGE = JSON.stringify({
  type: 'feature_flags',
  data: { supports_preview_metadata: true },
});

const HEAD_BYTES = 8;

const MetadataSchema = z.looseObject({ prompt_id: z.string().min(1) });

/** `image/jpeg` or `image/png` by the file's own first bytes; undefined for anything else. */
const mimeOf = (bytes: Uint8Array): string | undefined => {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  const png = [0x89, 0x50, 0x4e, 0x47];
  return png.every((byte, at) => bytes[at] === byte) ? 'image/png' : undefined;
};

/** A preview and the prompt it was made for. */
export interface PromptPreview {
  readonly promptId: string;
  readonly preview: EnginePreview;
}

/**
 * Reads one binary frame of ComfyUI's socket as a preview: `uint32 type (4)`, `uint32 metadata length`,
 * that many bytes of JSON holding `prompt_id`, then the JPEG or PNG. Undefined — the frame is dropped — for
 * any other type (type 1 has no prompt to route by), a frame over 1 MiB, a truncated or malformed one, a
 * metadata without a `prompt_id`, or an image that is neither JPEG nor PNG.
 */
export const parsePreviewFrame = (data: ArrayBuffer): PromptPreview | undefined => {
  if (data.byteLength < HEAD_BYTES || data.byteLength > MAX_PREVIEW_FRAME_BYTES) {
    return undefined;
  }
  const view = new DataView(data);
  if (view.getUint32(0) !== PREVIEW_WITH_METADATA) {
    return undefined;
  }
  const metadataEnd = HEAD_BYTES + view.getUint32(4);
  if (metadataEnd >= data.byteLength) {
    return undefined; // the metadata runs past the frame, or no image follows it
  }
  let promptId: string;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(
      new Uint8Array(data, HEAD_BYTES, metadataEnd - HEAD_BYTES),
    );
    const metadata = MetadataSchema.safeParse(JSON.parse(text));
    if (!metadata.success) {
      return undefined;
    }
    promptId = metadata.data.prompt_id;
  } catch {
    return undefined;
  }
  const bytes = new Uint8Array(data.slice(metadataEnd));
  const mime = mimeOf(bytes);
  return mime === undefined ? undefined : { promptId, preview: { mime, bytes } };
};
