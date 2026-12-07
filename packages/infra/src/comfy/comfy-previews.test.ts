import { describe, expect, it } from 'vitest';

import {
  FEATURE_FLAGS_MESSAGE,
  MAX_PREVIEW_FRAME_BYTES,
  parsePreviewFrame,
} from './comfy-previews.ts';
import { previewFrame } from './testing/fake-comfy-server.ts';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]);

/** A frame as an `ArrayBuffer`, the way the socket delivers it. */
const buffer = (frame: Buffer): ArrayBuffer =>
  frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength) as ArrayBuffer;

describe('FEATURE_FLAGS_MESSAGE', () => {
  it('asks for previews with their metadata', () => {
    expect(JSON.parse(FEATURE_FLAGS_MESSAGE)).toEqual({
      type: 'feature_flags',
      data: { supports_preview_metadata: true },
    });
  });
});

describe('parsePreviewFrame', () => {
  it('reads a type-4 frame as built by ComfyUI’s server.py: the prompt and the image', () => {
    const found = parsePreviewFrame(buffer(previewFrame('prompt-1', JPEG)));

    expect(found?.promptId).toBe('prompt-1');
    expect(found?.preview.mime).toBe('image/jpeg');
    expect(Buffer.from(found?.preview.bytes ?? [])).toEqual(JPEG);
    expect(parsePreviewFrame(buffer(previewFrame('prompt-1', PNG)))?.preview.mime).toBe(
      'image/png',
    );
  });

  it('drops the other frame types, among them type 1 which names no prompt', () => {
    for (const type of [1, 2, 3, 5]) {
      expect(parsePreviewFrame(buffer(previewFrame('prompt-1', JPEG, type)))).toBeUndefined();
    }
  });

  it('drops a frame over 1 MiB', () => {
    const big = Buffer.concat([JPEG, Buffer.alloc(MAX_PREVIEW_FRAME_BYTES)]);

    expect(parsePreviewFrame(buffer(previewFrame('prompt-1', big)))).toBeUndefined();
    const edge = Buffer.concat([JPEG, Buffer.alloc(MAX_PREVIEW_FRAME_BYTES - 200)]);
    expect(parsePreviewFrame(buffer(previewFrame('prompt-1', edge)))).toBeDefined();
  });

  it('drops malformed frames: short, truncated metadata, bad JSON, no prompt id, not an image', () => {
    const head = (length: number): Buffer => {
      const bytes = Buffer.alloc(8);
      bytes.writeUInt32BE(4, 0);
      bytes.writeUInt32BE(length, 4);
      return bytes;
    };
    const frames = [
      Buffer.from([0, 0, 0, 4]), // shorter than the head
      Buffer.concat([head(500), Buffer.from('{}'), JPEG]), // metadata runs past the end
      Buffer.concat([head(2), Buffer.from('{}')]), // no image after the metadata
      Buffer.concat([head(3), Buffer.from('{x}'), JPEG]), // not JSON
      Buffer.concat([head(2), Buffer.from('{}'), JPEG]), // no prompt_id
      Buffer.concat([head(15), Buffer.from('{"prompt_id":7}'), JPEG]), // prompt_id not a string
      Buffer.concat([head(2), Buffer.from([0xff, 0xfe]), JPEG]), // metadata not UTF-8
      previewFrame('prompt-1', Buffer.from('GIF89a-not-a-preview')), // neither JPEG nor PNG
    ];

    for (const frame of frames) {
      expect(parsePreviewFrame(buffer(frame))).toBeUndefined();
    }
  });
});
