import { readFile, stat } from 'node:fs/promises';
import { win32 } from 'node:path';

import { AppError, FrameIdSchema } from '@onart/contracts';
import { EXPORT_FORMATS, isSealedFrame } from '@onart/core';

import { previewSizeOf } from './preview-size.ts';

import type { SessionLogs } from '../session-logs.ts';
import type { ExportFormat, ExportFrame, FrameBytes, GetFrame, GetPreview } from '@onart/core';
import type { Context } from 'hono';
import type { Logger } from 'pino';

/** What `GET /files/:id` needs: the `frames.get` and preview use cases and a logger. */
export interface FrameFileDeps {
  getFrame: GetFrame;
  getPreview: GetPreview;
  exportFrame: ExportFrame;
  /**
   * The one reader of stored pictures: a frame whose row names a sealed container (a frame of the anonymous session) is
   * opened from it in memory per request. Absent: the file at the frame's path is served as it is.
   */
  frameBytes?: FrameBytes | undefined;
  log: Logger;
  /** Where a line about a frame of the anonymous session goes: its own log. Absent: `log`. */
  sessionLogs?: Pick<SessionLogs, 'of'> | undefined;
}

/** The `Content-Type` of a stored frame file, by its extension (an imported picture may be a JPEG or WebP). */
const storedContentType = (path: string): string => {
  const extension = win32.extname(path).toLowerCase();
  if (extension === '.jpg' || extension === '.jpeg') {
    return 'image/jpeg';
  }
  return extension === '.webp' ? 'image/webp' : 'image/png';
};

/** A frame id's bytes never change, so a browser may keep them for a year. */
const CACHE_CONTROL = 'private, max-age=31536000, immutable';

/** The headers every frame file carries, whatever its bytes; `disposition` is the full header value. */
const fileHeaders = (contentType: string, disposition: string): Record<string, string> => ({
  'Content-Type': contentType,
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': CACHE_CONTROL,
  'Content-Disposition': disposition,
});

/**
 * The `Content-Disposition` of a file: `filename` is an ASCII fallback (anything
 * else, `"`, `\` and `%` become `_`), `filename*` (RFC 5987) carries the exact UTF-8 name.
 */
const dispositionOf = (type: 'inline' | 'attachment', name: string): string => {
  const fallback = name.replace(/[^\x20-\x7e]|["\\%]/gu, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
};

/** `Content-Disposition: inline` with the frame's human name (shown in the browser). */
export const inlineDisposition = (name: string): string => dispositionOf('inline', name);

/** `Content-Disposition: attachment` with the frame's human name («Зберегти як…»). */
const attachmentDisposition = (name: string): string => dispositionOf('attachment', name);

const isMissing = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR');

/** What `GET /files/:id` serves: bytes at `path`, with this type and download name. */
interface ServedFile {
  path: string;
  contentType: string;
  name: string;
  /** `attachment` for `download=1`; the file is shown inline by default. */
  download?: boolean;
}

/**
 * Answers with `file`: the headers every frame file shares and its bytes (HEAD: only the length).
 * The file is read whole — a frame is a few MB, a preview far less — so no file handle outlives the
 * request: a stream's handle that a client abandons before reading is closed by the garbage
 * collector, which Node 26 turns into a crash (`ERR_INVALID_STATE`). A file gone from disk is
 * `NOT_FOUND`.
 */
const serveFile = async (
  c: Context,
  { path, contentType, name, download = false }: ServedFile,
  onMissing: () => void,
): Promise<Response> => {
  const missing = (error: unknown): never => {
    if (isMissing(error)) {
      onMissing();
    }
    throw error;
  };
  const headers = fileHeaders(
    contentType,
    download ? attachmentDisposition(name) : inlineDisposition(name),
  );
  if (c.req.method === 'HEAD') {
    const { size } = await stat(path).catch(missing);
    return new Response(null, { headers: { ...headers, 'Content-Length': String(size) } });
  }
  const bytes = await readFile(path).catch(missing);
  return new Response(bytes, {
    headers: { ...headers, 'Content-Length': String(bytes.byteLength) },
  });
};

/** What `GET /files/:id` and `GET /assets/:id` serve from memory: bytes opened or made for this request alone (no file to stat or read). */
interface ServedBytes {
  bytes: Uint8Array;
  contentType: string;
  name: string;
  download?: boolean;
  /** Replaces the year-long `Cache-Control` of a frame's bytes, for bytes that can change under the same URL. */
  cacheControl?: string;
}

/** Answers with `file`: the shared headers and its bytes (HEAD: only the length). */
export const serveBytes = (
  c: Context,
  { bytes, contentType, name, download = false, cacheControl }: ServedBytes,
): Response => {
  const headers = fileHeaders(
    contentType,
    download ? attachmentDisposition(name) : inlineDisposition(name),
  );
  if (cacheControl !== undefined) {
    headers['Cache-Control'] = cacheControl;
  }
  headers['Content-Length'] = String(bytes.length);
  return new Response(c.req.method === 'HEAD' ? null : bytes, { headers });
};

/**
 * Reads `?format=`: absent is `undefined` (the stored PNG as it is).
 * @throws {AppError} `INVALID_INPUT` for any other value than `png`, `jpeg` or `webp`.
 */
const formatOf = (c: Context): ExportFormat | undefined => {
  const values = c.req.queries('format');
  if (values === undefined) {
    return undefined;
  }
  const format = EXPORT_FORMATS.find((one) => values.length === 1 && one === values[0]);
  if (format === undefined) {
    throw new AppError('INVALID_INPUT', `format must be one of ${EXPORT_FORMATS.join(', ')}`, {
      details: { allowed: [...EXPORT_FORMATS] },
    });
  }
  return format;
};

/**
 * Reads `?download=`: absent is false, `1` is true.
 * @throws {AppError} `INVALID_INPUT` for anything else.
 */
const downloadOf = (c: Context): boolean => {
  const values = c.req.queries('download');
  if (values === undefined) {
    return false;
  }
  if (values.length !== 1 || values[0] !== '1') {
    throw new AppError('INVALID_INPUT', 'download must be 1');
  }
  return true;
};

/**
 * `GET /files/:id[?w=256|768|1600][?format=png|jpeg|webp][&download=1]`: the original file of a frame (a PNG; an imported picture keeps its JPEG or WebP, and the
 * `Content-Type` follows the stored extension), or with `w` its WebP preview (made on first request, then read
 * from `data/cache/thumbs`), or with `format` the frame saved in that format: `png` is the
 * stored bytes plus our `onart` iTXt chunk (an imported frame has none: its PNG is the stored bytes,
 * or a transcode of a JPEG or WebP, which is what the clipboard needs), `jpeg` and `webp` are encoded on
 * the fly (the stored file never changes). `download=1` makes the answer an attachment with the
 * frame's human name and the right extension. The id is validated with `FrameIdSchema`, `w`
 * against the three sizes, and the paths come only from the frame's database row and the
 * preview cache, never from the request. An unknown id or a file gone from disk is
 * `NOT_FOUND` (the latter is logged at `warn`: the row and the disk disagree). The stored PNG
 * and previews are streamed; an exported format is built in memory. All carry the same headers.
 * @throws {AppError} `INVALID_INPUT` for a malformed id, an unknown `w`, `format` or `download`,
 * or `w` together with `format`; `NOT_FOUND` as above.
 */
export const frameFileHandler =
  ({ getFrame, getPreview, exportFrame, frameBytes, log, sessionLogs }: FrameFileDeps) =>
  async (c: Context): Promise<Response> => {
    const id = FrameIdSchema.safeParse(c.req.param('id'));
    if (!id.success) {
      throw new AppError('INVALID_INPUT', 'Not a frame id');
    }
    const size = previewSizeOf(c);
    const format = formatOf(c);
    const download = downloadOf(c);
    if (size !== undefined && format !== undefined) {
      throw new AppError('INVALID_INPUT', 'w and format cannot be combined');
    }
    const gone = (path: string): never => {
      // a session frame's path holds words of its prompt: its line goes to the session's own log
      (sessionLogs?.of(log, id.data) ?? log).warn(
        { frameId: id.data, path },
        'a frame row points at a file that is gone',
      );
      throw new AppError('NOT_FOUND', `The file of frame ${id.data} is missing`, {
        details: { id: id.data },
      });
    };
    /** A missing file of a frame answers as `gone`; any other failure is the caller's. */
    const goneOrThrow = (error: unknown): never => {
      const missing =
        error instanceof AppError && error.code === 'NOT_FOUND' && error.details?.path;
      if (typeof missing === 'string') {
        gone(missing);
      }
      throw error;
    };
    if (format !== undefined) {
      const file = await exportFrame({ id: id.data, format }).catch(goneOrThrow);
      return serveBytes(c, { ...file, download });
    }
    if (size === undefined) {
      const frame = await getFrame({ id: id.data });
      const path = frame.files.image.win;
      const stored = { contentType: storedContentType(path), name: win32.basename(path), download };
      if (frameBytes !== undefined && isSealedFrame(frame)) {
        const bytes = await frameBytes.read(frame).catch(goneOrThrow);
        return serveBytes(c, { bytes, ...stored });
      }
      return serveFile(c, { path, ...stored }, () => {
        gone(path);
      });
    }
    const preview = await getPreview({ id: id.data, size }).catch(goneOrThrow);
    if (preview.bytes !== undefined) {
      return serveBytes(c, {
        bytes: preview.bytes,
        contentType: 'image/webp',
        name: preview.name,
        download,
      });
    }
    return serveFile(
      c,
      { path: preview.path, contentType: 'image/webp', name: preview.name, download },
      () => {
        gone(preview.path);
      },
    );
  };
