import { makeOwnerPictures } from './owner-picture.ts';
import { onceUnlessAbandoned } from './pool.ts';

import type { OwnerPictures } from './owner-picture.ts';
import type { SharedRun } from './pool.ts';
import type {
  HubImageClient,
  HubImages,
  HubImageType,
  HubOwnerClient,
  OwnerPictureCache,
} from './ports.ts';
import type { ThumbIndex } from './thumb-index.ts';
import type { ImageResizer, PreviewSize } from '../../frames/index.ts';
import type { Clock } from '../../system/index.ts';

/** A picture of a model card as the studio keeps it: the original's bytes and what they are. */
export interface HubOriginal {
  readonly bytes: Uint8Array;
  readonly type: HubImageType;
}

/**
 * What `GET /hub/images/<key>` is answered from (`null` is a 404), and with it the author pictures of
 * `GET /hub/owners/<name>/picture`: `ownerKey` registers the owner's picture, which `preview` and `original` then serve.
 */
export interface HubImageUseCase extends OwnerPictures {
  /**
   * The WebP of `key` whose long side is `size` px (never enlarged), or `null`. When `signal` aborts the call rejects, and the
   * fetch it waited for stops unless another call still waits for it.
   */
  preview(key: string, size: PreviewSize, signal?: AbortSignal): Promise<Uint8Array | null>;
  /** The original as fetched from Hugging Face, with its sniffed type, or `null`; `signal` as for `preview`. */
  original(key: string, signal?: AbortSignal): Promise<HubOriginal | null>;
}

/** What `makeHubImage` needs. */
export interface HubImageDeps {
  client: HubImageClient & HubOwnerClient;
  /** Where the owners' picture addresses are kept. */
  ownerCache: OwnerPictureCache;
  clock: Clock;
  images: HubImages;
  resizer: ImageResizer;
  index: ThumbIndex;
  /** Encodes at most this many pictures at once; 2. */
  concurrency?: number;
  /** Aborts the fetches of a stopping studio. */
  signal?: AbortSignal;
}

/** A kept original with its file; the promise of it is shared by every caller of a key. */
type Loaded = { path: string; bytes: Uint8Array; type: HubImageType } | null;

/** Runs at most `limit` jobs at once; the rest wait their turn. */
function makeSlots(limit: number): <T>(work: () => Promise<T>) => Promise<T> {
  const waiting: (() => void)[] = [];
  let running = 0;
  return async (work) => {
    while (running >= limit) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    running += 1;
    try {
      return await work();
    } finally {
      running -= 1;
      waiting.shift()?.();
    }
  };
}

/**
 * Counts the runs in flight per key. `keys` is one live set: it changes as runs enter and leave, so a reader that holds
 * it (the file cap's trim) sees a run that started after the reader was handed it.
 */
function makeBusy(): {
  enter(key: string): void;
  leave(key: string): void;
  keys: ReadonlySet<string>;
} {
  const counts = new Map<string, number>();
  const keys = new Set<string>();
  return {
    enter: (key) => {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      keys.add(key);
    },
    leave: (key) => {
      const left = (counts.get(key) ?? 1) - 1;
      if (left <= 0) {
        counts.delete(key);
        keys.delete(key);
      } else {
        counts.set(key, left);
      }
    },
    keys,
  };
}

/** A kept original that is a picture, or `null` (nothing kept, or bytes no PNG / JPEG / WebP). */
const typed = (
  found: { path: string; bytes: Uint8Array; type: HubImageType | undefined } | null,
): Loaded => (found?.type === undefined ? null : { ...found, type: found.type });

/**
 * Builds the source of the hub pictures: `original(key)` is the picture as Hugging Face has it,
 * `preview(key, size)` a WebP of one of the frame preview sizes. Only a key the {@link ThumbIndex} registered is ever
 * fetched (never a URL from the request); a kept original or preview is served even when the index forgot the key.
 * Every size of a key shares one fetch, one `key:size` encodes once, and at most two encodes run at once. A caller whose `signal`
 * aborts leaves; a fetch (or an encode) stops when the last caller waiting for it has left, never while one still waits. A fetched
 * body that is not a PNG, JPEG or WebP is kept (so it is not fetched again) but never served: `null`. The client caps a
 * picture at 30 MB and refuses hosts outside Hugging Face and Civitai's image host. A key with a run in flight is passed to `putOriginal` as
 * busy (a live set: a run that starts while the put trims is seen too), so the file cap never trims an original that a run is encoding.
 * @throws {AppError} the client's or the resizer's error when the picture cannot be fetched or decoded; a later call retries.
 */
export function makeHubImage(deps: HubImageDeps): HubImageUseCase {
  const slot = makeSlots(deps.concurrency ?? 2);
  const busy = makeBusy();
  const loads = new Map<string, SharedRun<Loaded>>();
  const encodes = new Map<string, SharedRun<Uint8Array | null>>();

  const load = async (key: string, signal: AbortSignal): Promise<Loaded> => {
    const kept = await deps.images.readOriginal(key);
    if (kept !== null) {
      return typed(kept);
    }
    const url = deps.index.urlOf(key);
    if (url === undefined) {
      return null;
    }
    // the fetch ends with the studio and when no page waits for the picture any more
    const bytes = await deps.client.image(
      url,
      deps.signal === undefined ? signal : AbortSignal.any([deps.signal, signal]),
    );
    const put = await deps.images.putOriginal(key, bytes, busy.keys);
    return typed({ path: put.path, bytes, type: put.type });
  };

  const loaded = (key: string, signal: AbortSignal | undefined): Promise<Loaded> =>
    onceUnlessAbandoned(loads, key, signal, (own) => load(key, own));

  const encode = async (
    key: string,
    size: PreviewSize,
    signal: AbortSignal,
  ): Promise<Uint8Array | null> => {
    const done = await deps.images.readPreview(key, size);
    if (done !== null) {
      return done;
    }
    const source = await loaded(key, signal);
    if (source === null) {
      return null;
    }
    const target = deps.images.previewTarget(key, size);
    await slot(() => deps.resizer.toWebp({ source: source.path, target, longSide: size }));
    const made = await deps.images.readPreview(key, size);
    if (made === null) {
      throw new Error(`The preview ${key} at ${String(size)} was not written`);
    }
    return made;
  };

  const owners = makeOwnerPictures({
    client: deps.client,
    cache: deps.ownerCache,
    index: deps.index,
    clock: deps.clock,
  });
  return {
    ...owners,
    original: async (key, signal) => {
      const found = await loaded(key, signal);
      return found === null ? null : { bytes: found.bytes, type: found.type };
    },
    preview: (key, size, signal) =>
      onceUnlessAbandoned(encodes, `${key}:${String(size)}`, signal, (own) => {
        busy.enter(key);
        return encode(key, size, own).finally(() => {
          busy.leave(key);
        });
      }),
  };
}
