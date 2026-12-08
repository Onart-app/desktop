import { ACT_DOWNLOAD_KINDS } from '@onart/contracts';

import { bytesOf, fileKey, modelFileKey, percentOfBytes } from '../../shared/lib/index.ts';

import type {
  ActDownloadEvent,
  ActDownloadKind,
  ActiveDownload,
  DownloadLeftover,
  FailedDownload,
  HelperDownloadEvent,
  HelperId,
  LlmDownloadEvent,
  LoraDownloadEvent,
  ModelDownloadEvent,
  ModelFileRef,
  StudioEvent,
} from '@onart/contracts';

/**
 * One `models.download`, `loras.download`, `llm.download`, `helpers.download` event, or an act's (`update.download`, `engine.download`,
 * `llama.download`), with the catalog it came from.
 */
export type DownloadFeed =
  | { catalog: 'models'; event: ModelDownloadEvent }
  | { catalog: 'loras'; event: LoraDownloadEvent }
  | { catalog: 'llm'; event: LlmDownloadEvent }
  | { catalog: 'helpers'; event: HelperDownloadEvent }
  | { catalog: ActDownloadKind; event: ActDownloadEvent };

/**
 * What stops a download: a model (all its files, `models.cancelDownload`; every model's without a `target`; one file of it with `file`) or one Hugging Face file
 * (`loras.cancelDownload`, `llm.cancelDownload`) or one helper model (`helpers.cancel`); a LoRA file carries the `model` it was queued for, so the stop can queue it again.
 * An act's files stop with their act (`update.cancel`, `environment.cancel`): the app's update, the engine's install, llama.cpp's install.
 */
export type DownloadCancel =
  | { catalog: 'models'; target?: string | undefined; file?: ModelFileRef | undefined }
  | { catalog: 'loras'; repo: string; path: string; model: string | undefined }
  | { catalog: 'llm'; repo: string; path: string }
  | { catalog: 'helpers'; id: HelperId }
  | { catalog: ActDownloadKind };

/** The download event as the list reads it, or null for any other event. */
export function downloadFeedOf(event: StudioEvent): DownloadFeed | null {
  switch (event.type) {
    case 'models.download':
      return { catalog: 'models', event: event.data };
    case 'loras.download':
      return { catalog: 'loras', event: event.data };
    case 'llm.download':
      return { catalog: 'llm', event: event.data };
    case 'helpers.download':
      return { catalog: 'helpers', event: event.data };
    case 'update.download':
      return { catalog: 'update', event: event.data };
    case 'engine.download':
      return { catalog: 'engine', event: event.data };
    case 'llama.download':
      return { catalog: 'llama', event: event.data };
    default:
      return null;
  }
}

/** An act's file on the list: the app's update, the engine's install or llama.cpp's install. */
type ActFile = Extract<ActiveDownload, { catalog: ActDownloadKind }>;

/** Whether a catalog is an act's. */
const isActCatalog = (catalog: string): boolean =>
  (ACT_DOWNLOAD_KINDS as readonly string[]).includes(catalog);

/** Whether a file of the list is an act's. */
const isActFile = (file: ActiveDownload): file is ActFile => isActCatalog(file.catalog);

/** Whether an event is an act's. */
const isActFeed = (
  feed: DownloadFeed,
): feed is Extract<DownloadFeed, { catalog: ActDownloadKind }> => isActCatalog(feed.catalog);

/** A file's identity in the list, the same whether it came from `models.downloads` or from an event. */
export function downloadKey(file: ActiveDownload | DownloadFeed): string {
  const item = 'event' in file ? { catalog: file.catalog, ...file.event } : file;
  if ('target' in item) {
    return `models\u0000${modelFileKey(item.target, item.role, item.variant)}`;
  }
  if ('id' in item) {
    return `helpers\u0000${item.id}`;
  }
  return 'sha256' in item
    ? `${item.catalog}\u0000${item.sha256}`
    : `${item.catalog}\u0000${fileKey(item.repo, item.path)}`;
}

/** The file as the list holds it, from an event that says it waits or runs; null for an event that ends it. */
export function activeOfEvent(feed: DownloadFeed): ActiveDownload | null {
  const { event } = feed;
  if (event.state !== 'queued' && event.state !== 'downloading') {
    return null;
  }
  const progress = {
    name: event.name,
    state: event.state,
    received: event.received,
    total: event.total,
    percent: event.percent,
    run: event.run,
  };
  if (feed.catalog === 'models') {
    const { target, role, variant } = feed.event;
    return {
      catalog: 'models',
      target,
      role,
      ...(variant === undefined ? {} : { variant }),
      ...progress,
    };
  }
  if (feed.catalog === 'helpers') {
    return { catalog: 'helpers', id: feed.event.id, ...progress };
  }
  if (isActFeed(feed)) {
    const { sha256, label } = feed.event;
    return { catalog: feed.catalog, sha256, label, ...progress };
  }
  const { repo, path } = feed.event;
  return feed.catalog === 'loras' && feed.event.model !== undefined
    ? { catalog: 'loras', repo, path, model: feed.event.model, ...progress }
    : { catalog: feed.catalog, repo, path, ...progress };
}

/** A file of the lists that is no model's and no act's: a Hugging Face file (a LoRA or a GGUF) or a helper model. */
type OwnFile = Exclude<
  ActiveDownload | FailedDownload | DownloadLeftover,
  { catalog: 'models' | ActDownloadKind }
>;

/**
 * The identity of a file that is no model's, as the calls of its catalog take it: what `cancelDownload` / `helpers.cancel` stops and
 * what `queueAgain` queues (a LoRA carries the adapter it was queued for).
 */
export function ownFileOf(
  file: OwnFile,
): Extract<DownloadCancel, { catalog: 'loras' | 'llm' | 'helpers' }> {
  if (file.catalog === 'helpers') {
    return { catalog: 'helpers', id: file.id };
  }
  return file.catalog === 'loras'
    ? { catalog: 'loras', repo: file.repo, path: file.path, model: file.model }
    : { catalog: 'llm', repo: file.repo, path: file.path };
}

/** What `cancelDownload` of the file's catalog takes to stop it. */
function cancelOf(file: ActiveDownload): DownloadCancel {
  if (file.catalog === 'models') {
    return { catalog: 'models', target: file.target };
  }
  return isActFile(file) ? { catalog: file.catalog } : ownFileOf(file);
}

/** What a file belongs to, as the list groups it: a model by its `target`, a Hugging Face repo by its name, an act by its kind. Files of one owner are one row. */
export function ownerKey(file: ActiveDownload | DownloadFeed): string {
  const item = 'event' in file ? { catalog: file.catalog, ...file.event } : file;
  if ('target' in item) {
    return `models\u0000${item.target}`;
  }
  if ('id' in item) {
    return `helpers\u0000${item.id}`;
  }
  return 'sha256' in item ? item.catalog : `${item.catalog}\u0000${item.repo}`;
}

/**
 * What stops every file of one owner (one row of the list): a model is one call for the whole model, an act is one call for its whole
 * download (its files stop with it), a repo's files each stop on their own (the studio cancels a Hugging Face file alone), a helper model
 * is one file.
 */
export function cancelsOf(files: readonly ActiveDownload[]): DownloadCancel[] {
  const first = files[0];
  if (first === undefined) {
    return [];
  }
  return first.catalog === 'models' || isActFile(first) ? [cancelOf(first)] : files.map(cancelOf);
}

/** How long the bytes of the run may stand still before the download is called stalled (ms). */
const STALL_MS = 5000;

/** Whether the bytes of the run stood still for {@link STALL_MS} at `now`; `movedAt` is the store's, null with nothing queued. */
export const isStalled = (movedAt: number | null, now: number): boolean =>
  movedAt !== null && now - movedAt >= STALL_MS;

/** The part of the list's files that has not finished, as one figure. */
export interface DownloadTotals {
  /** Files still queued or downloading. */
  files: number;
  /** Bytes of the run on disk: the finished files' and the live ones'. */
  received: number;
  /** Bytes of the run: every file that was in the queue since it was last empty. */
  total: number;
  /** Bytes the live files still have to fetch. */
  remaining: number;
  /** `received / total` as a whole percent; 0 with no bytes. */
  percent: number;
}

/**
 * How far the download of one owner (the files of a model, a repo, a helper model or an act) is, as every surface says it: the studio's own
 * figure (`run`), taken from the file that runs (the freshest), else from the first. Nothing is added up here.
 */
export function ownerFigure(files: readonly ActiveDownload[]): ActiveDownload['run'] {
  const [first] = files;
  const running = files.find((file) => file.state === 'downloading') ?? first;
  if (running === undefined) {
    throw new Error('an owner needs a file');
  }
  return running.run;
}

/** The percent of the owner whose file runs, as its row in the popover says it; null while no file downloads. */
export function runningPercent(files: readonly ActiveDownload[]): number | null {
  const running = files.find((file) => file.state === 'downloading');
  if (running === undefined) {
    return null;
  }
  const key = ownerKey(running);
  return ownerFigure(files.filter((file) => ownerKey(file) === key)).percent;
}

/**
 * The queue as one figure: the files still to come count with their bytes, and the files that finished since the queue
 * was last empty (`doneBytes`) stay in both sides, so the percent never steps back when a file leaves the list.
 */
export function totalsOf(files: readonly ActiveDownload[], doneBytes: number): DownloadTotals {
  const live = bytesOf(files);
  const total = doneBytes + live.total;
  const received = doneBytes + live.received;
  return {
    files: files.length,
    received,
    total,
    remaining: live.total - live.received,
    percent: percentOfBytes(received, total),
  };
}
