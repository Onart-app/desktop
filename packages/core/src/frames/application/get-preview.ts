import { AppError } from '@onart/contracts';

import { joinWindows } from '../domain/frame-name.ts';
import { PREVIEW_SIZES, previewFileName } from '../domain/preview.ts';
import { sessionPreviewName } from '../domain/session-frame.ts';

import type { PreviewSize } from '../domain/preview.ts';
import type { GetFrame } from './get-frame.ts';
import type { FrameFiles, ImageResizer, ImageTranscoder } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** What `frames.preview` needs. */
export interface GetPreviewDeps {
  getFrame: GetFrame;
  /** Only `exists` is used: is the preview already cached? */
  files: Pick<FrameFiles, 'exists'>;
  resizer: ImageResizer;
  /** The cache folder, `data\cache\thumbs`. */
  thumbsDir: string;
  /** How many encodes may run at once; 2 by default, so the UI stays responsive. */
  maxParallel?: number;
  /** The encodes in progress, shared with `makeFrameActions` so a purge waits for them; one of its own when absent. */
  encodes?: PreviewEncodes;
  /**
   * The anonymous session's previews: made in memory from the opened picture, sealed under the session's previews
   * folder and answered as bytes, so no plain preview ever lies on disk. Absent: every preview is a cached WebP file.
   */
  session?: SessionPreviews | undefined;
}

/** What a preview of a session frame stands on. */
export interface SessionPreviews {
  pictures: SessionPictures;
  /** Tells which project a frame belongs to. */
  projects: Pick<ProjectRepository, 'findById'>;
  /** Encodes the opened picture as a WebP of the wanted size (`longSide`), in memory. */
  transcoder: Pick<ImageTranscoder, 'transcode'>;
}

/**
 * The preview encodes in progress, by cache file name. `makeGetPreview` registers each encode here and
 * `makeFrameActions` (purge) asks for a frame's encodes to settle before it removes the frame's cache files,
 * so a late encode never leaves a WebP that nothing would delete.
 */
export interface PreviewEncodes {
  /** The running encodes, key = the cache file name (`<id>_<size>.webp`). */
  readonly running: Map<string, Promise<void>>;
  /** Resolves when every encode running now for `id` has ended, however it ended. */
  settled(id: FrameId): Promise<void>;
}

/** An empty registry of preview encodes. */
export const makePreviewEncodes = (): PreviewEncodes => {
  const running = new Map<string, Promise<void>>();
  return {
    running,
    settled: async (id) => {
      const pending = PREVIEW_SIZES.map((size) => running.get(previewFileName(id, size))).filter(
        (work) => work !== undefined,
      );
      await Promise.allSettled(pending);
    },
  };
};

/**
 * A preview ready to serve: the cached WebP file of a normal frame (`path`), or the bytes of a session frame's preview,
 * opened from its sealed file for this request alone (`bytes`). Exactly one of the two.
 */
export type Preview = {
  /** The frame's file name with `.webp` for `Content-Disposition`, e.g. `red-scarf_qwen21_s201.webp`. */
  readonly name: string;
} & (
  | {
      /** The cached WebP, a Windows absolute path. */
      readonly path: string;
      readonly bytes?: undefined;
    }
  | { readonly bytes: Uint8Array; readonly path?: undefined }
);

/** Answers `GET /files/<id>?w=<size>`: the preview of a frame, made on first use (cached as a file, or sealed for a session frame). */
export type GetPreview = (input: { id: FrameId; size: PreviewSize }) => Promise<Preview>;

const DEFAULT_PARALLEL = 2;

/**
 * Runs tasks with at most `max` at a time. A finished task hands its slot straight to the
 * next waiting one, so a newcomer cannot jump the queue and push the count over `max`.
 */
const makeLimit = (max: number) => {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= max) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      running += 1;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next === undefined) {
        running -= 1;
      } else {
        next();
      }
    }
  };
};

/**
 * Builds the preview use case. A frame id's bytes never change, so a
 * cached `<frameId>_<size>.webp` is reused forever and never revalidated. A frame of the anonymous session has its preview
 * made from the opened picture in memory and kept sealed as `<previews>\<frameId>_<size>`; each request opens it
 * again. Concurrent requests
 * for one preview share one encode (the check for the file is part of it), and at most
 * `maxParallel` encodes run at a time; the rest wait their turn. A failed encode is not
 * cached: the next request tries again.
 * @throws {AppError} `NOT_FOUND` for an unknown frame or a PNG gone from disk, `INTERNAL`
 * when the PNG cannot be decoded.
 */
export const makeGetPreview = ({
  getFrame,
  files,
  resizer,
  thumbsDir,
  maxParallel = DEFAULT_PARALLEL,
  encodes = makePreviewEncodes(),
  session,
}: GetPreviewDeps): GetPreview => {
  const limit = makeLimit(maxParallel);
  const inFlight = encodes.running;

  const ensure = (
    cacheName: string,
    target: string,
    encode: () => Promise<void>,
  ): Promise<void> => {
    const running = inFlight.get(cacheName);
    if (running !== undefined) {
      return running;
    }
    const made = (async () => {
      if (!(await files.exists(target))) {
        await limit(encode);
      }
    })().finally(() => {
      inFlight.delete(cacheName);
    });
    inFlight.set(cacheName, made);
    return made;
  };

  /** A session frame's preview: sealed once from the opened picture, opened again for every request. */
  const sealed = async (
    { pictures, projects, transcoder }: SessionPreviews,
    frame: Frame,
    size: PreviewSize,
  ): Promise<Preview | undefined> => {
    const project = projects.findById(frame.projectId);
    if (project === undefined || !pictures.isSession(project)) {
      return undefined;
    }
    const path = joinWindows(pictures.previewsRoot(project), sessionPreviewName(frame.id, size));
    await ensure(previewFileName(frame.id, size), path, async () => {
      const { image } = await pictures.read(frame.files.image.win);
      const webp = await transcoder.transcode({ source: image, format: 'webp', longSide: size });
      await pictures.write(path, '', webp);
    });
    return { name: `${frame.id}.webp`, bytes: (await pictures.read(path)).image };
  };

  return async ({ id, size }) => {
    const frame = await getFrame({ id });
    if (frame.status === 'purged') {
      // its files are gone for good; never encode a preview that nothing would ever delete
      throw new AppError('NOT_FOUND', `Frame ${id} was deleted for good`, { details: { id } });
    }
    const kept = session === undefined ? undefined : await sealed(session, frame, size);
    if (kept !== undefined) {
      return kept;
    }
    const source = frame.files.image.win;
    const cacheName = previewFileName(frame.id, size);
    const path = joinWindows(thumbsDir, cacheName);
    await ensure(cacheName, path, () => resizer.toWebp({ source, target: path, longSide: size }));
    const png = source.split('\\').at(-1) ?? frame.id;
    return { path, name: `${png.replace(/\.(?:png|jpe?g|webp)$/i, '')}.webp` };
  };
};
