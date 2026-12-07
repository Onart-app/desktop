import { win32 } from 'node:path';

import { embedOnartChunk, onartMetadata } from '../domain/png-metadata.ts';

import type { GetFrame } from './get-frame.ts';
import type { FrameBytes, ImageTranscoder } from './ports.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** The formats `GET /files/<id>?format=` can save a frame as. */
export const EXPORT_FORMATS = ['png', 'jpeg', 'webp'] as const;
/** One of `EXPORT_FORMATS`. */
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** What `makeExportFrame` needs. */
export interface ExportFrameDeps {
  getFrame: GetFrame;
  transcoder: Pick<ImageTranscoder, 'transcode'>;
  /** The one reader of the stored picture: a session frame is opened from its sealed container. */
  frameBytes: FrameBytes;
}

/** A frame encoded for «Зберегти як…», or for the clipboard (`png`). */
export interface ExportedFrame {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  /** The frame's human file name with the extension of `format` (`.jpg` for JPEG). */
  readonly name: string;
}

/** The frame's picture as `format`: stored bytes where they already are that, else a transcode. */
const encode = async (input: {
  transcoder: Pick<ImageTranscoder, 'transcode'>;
  frame: Frame;
  picture: Uint8Array;
  format: ExportFormat;
}): Promise<Uint8Array> => {
  const { transcoder, frame, picture, format } = input;
  if (frame.origin === 'generated') {
    return format === 'png'
      ? embedOnartChunk(picture, onartMetadata(frame))
      : transcoder.transcode({ source: picture, format });
  }
  return format === storedFormatOf(frame.files.image.win)
    ? picture
    : transcoder.transcode({ source: picture, format });
};

/** Answers `GET /files/<id>?format=…`: the frame's picture in that format. */
export type ExportFrame = (input: { id: FrameId; format: ExportFormat }) => Promise<ExportedFrame>;

/** The format a stored file has, by its extension (`png` when it has none we know). */
const storedFormatOf = (path: string): ExportFormat => {
  const extension = win32.extname(path).toLowerCase();
  if (extension === '.jpg' || extension === '.jpeg') {
    return 'jpeg';
  }
  return extension === '.webp' ? 'webp' : 'png';
};

const TYPES: Record<ExportFormat, { contentType: string; extension: string }> = {
  png: { contentType: 'image/png', extension: '.png' },
  jpeg: { contentType: 'image/jpeg', extension: '.jpg' },
  webp: { contentType: 'image/webp', extension: '.webp' },
};

/**
 * Builds the export use case. For a generated frame PNG is the stored bytes plus our `onart` iTXt chunk (made
 * on the fly; the stored file is never touched); JPEG (quality 92) and WebP (quality 90)
 * go through the transcoder. An imported frame has nothing to record: its format equal to the stored one
 * (a PNG for `png`) is the stored bytes as they are, any other goes through the transcoder (a JPEG or WebP
 * original as `png` is what the clipboard needs). The file comes only from the frame's database row, through `FrameBytes`: a
 * frame of the anonymous session is opened in memory from its sealed container and handed out as plain bytes (an export
 * door), nothing written.
 * @throws {AppError} `NOT_FOUND` for an unknown frame or a file gone from disk (details.path).
 */
export const makeExportFrame =
  ({ getFrame, transcoder, frameBytes }: ExportFrameDeps): ExportFrame =>
  async ({ id, format }) => {
    const frame = await getFrame({ id });
    const source = frame.files.image.win;
    const { contentType, extension } = TYPES[format];
    const bytes = await encode({
      transcoder,
      frame,
      picture: await frameBytes.read(frame),
      format,
    });
    const base = win32.basename(source, win32.extname(source));
    return { bytes, contentType, name: `${base}${extension}` };
  };
