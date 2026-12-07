import type { ActiveDownload, AppError } from '@onart/contracts';
import type {
  DownloadModels,
  DownloadSource,
  DownloadOutcome,
  DownloadProgress,
  EventBus,
  HubDownloads,
} from '@onart/core';
import type { Logger } from 'pino';

/**
 * One file to queue. `key` is the caller's identity for it (model files: `target\0role\0variant`, LoRAs:
 * `lora\0repo\0path`); the queue never looks inside it. `meta` is whatever the caller's events need.
 */
export interface QueueFile<M> {
  readonly key: string;
  readonly meta: M;
  readonly source: DownloadSource;
  readonly root: string;
  /** Set for a newer revision of an installed file: see `DownloadItem.makeRoom`. */
  readonly makeRoom?: (() => Promise<() => Promise<void>>) | undefined;
}

/** One file queued or downloading, as `publish` and the listings see it. */
export interface QueueEntry<M> {
  readonly key: string;
  /** Where the file stands among the files of every queue of the studio: they share one chain, which runs them in this order. */
  readonly order: number;
  readonly meta: M;
  state: 'queued' | 'downloading';
  received: number;
  readonly total: number;
  percent: number;
}

/** The states a queue reports, in the words of the `models.download` and `loras.download` events. */
export type QueueState = 'queued' | 'downloading' | 'downloaded' | 'failed' | 'cancelled';

/** The failure of one file as an event reports it: a reason slug and a human line. */
export interface QueueFailure {
  readonly reason: string;
  readonly message: string;
}

const DAMAGED_HINT =
  'A damaged copy of this file sits in the models folder: move it away, then download again';

/** The downloader's `reason` slug (`low-disk`, `http`, `exists`, …), else the error code in lower case. */
const reasonOf = (error: AppError): string => {
  const reason = error.details?.reason;
  return typeof reason === 'string' ? reason : error.code.toLowerCase();
};

const failureOf = (error: AppError | undefined): QueueFailure => {
  if (error === undefined) {
    return { reason: 'internal', message: 'The download failed' };
  }
  const reason = reasonOf(error);
  return { reason, message: reason === 'exists' ? DAMAGED_HINT : error.message };
};

/** What the queue is built from. */
export interface DownloadQueueDeps<M> {
  /** Core's one-at-a-time chain, shared by every queue of the studio (one writer, one network pipe). */
  readonly run: DownloadModels;
  /** The chain's counter ({@link import('./download-space.ts').DownloadChain.next}): a file's `order` among the files of every queue. */
  readonly nextOrder: () => number;
  readonly log: Logger;
  /** Names the files in the log line of a failure: `model`, `LoRA`. */
  readonly what: string;
  /**
   * Reports an entry's state: the caller turns it into its own event. Called with the entry as it stands
   * (`received`, `percent` current) and, for `failed`, the reason. Never called after `stop`.
   */
  readonly publish: (entry: QueueEntry<M>, state: QueueState, error?: QueueFailure) => void;
  /**
   * The file has landed and passed the downloader's check: the caller records what must not be lost (a LoRA's
   * origin). Unlike `publish` it is not silenced by `stop`: a rename that completes as the studio stops is still
   * recorded, and the database stays open until the queue's `stop` has resolved. Must not throw.
   */
  readonly onDownloaded?: (entry: QueueEntry<M>, outcome: DownloadOutcome) => void;
}

/** The queue's own record of an entry: the public fields plus the batch that holds it. */
interface Held<M> extends QueueEntry<M> {
  /** Aborts the batch that holds this entry. */
  readonly abort: () => void;
  /** Resolves when that batch has ended. */
  ended: Promise<unknown>;
  /** The entry's end was reported already (a cancel of a waiting entry), so the batch's own report is ignored. */
  settled: boolean;
}

/**
 * The state behind `models.files` progress and the `models.download` / `loras.download` events:
 * batches go to core's chain (one file at a time, all batches on one chain); every file reports `queued`,
 * `downloading` (throttled by the downloader) and its end through the caller's `publish`. A file is known by the
 * caller's key. After `stop` nothing is published, because the database closes next; `onDownloaded` still runs
 * for a file that lands before `stop` has resolved.
 */
export class DownloadQueue<M> {
  private readonly pending = new Map<string, Held<M>>();
  private readonly controllers = new Set<AbortController>();
  private readonly running = new Set<Promise<unknown>>();
  private halted = false;

  private readonly deps: DownloadQueueDeps<M>;

  constructor(deps: DownloadQueueDeps<M>) {
    this.deps = deps;
  }

  /** True once the studio is stopping: no new batch is accepted. */
  get stopped(): boolean {
    return this.halted;
  }

  /** Whether the key is queued or downloading. */
  has(key: string): boolean {
    return this.pending.has(key);
  }

  /** The entry with this key, when it is queued or downloading. */
  get(key: string): QueueEntry<M> | undefined {
    return this.pending.get(key);
  }

  /** Every queued or downloading entry, in the order they were queued. */
  entries(): QueueEntry<M>[] {
    return [...this.pending.values()];
  }

  /** Queues the files that are not queued yet as one batch on core's shared chain. */
  enqueue(files: readonly QueueFile<M>[]): void {
    const fresh = [...new Map(files.map((file) => [file.key, file])).values()].filter(
      ({ key }) => !this.pending.has(key),
    );
    if (fresh.length === 0) {
      return;
    }
    const controller = new AbortController();
    this.controllers.add(controller);
    const entries = fresh.map(({ key, meta, source }): Held<M> => ({
      key,
      order: this.deps.nextOrder(),
      meta,
      state: 'queued',
      received: 0,
      total: source.bytes,
      percent: 0,
      abort: () => {
        controller.abort();
      },
      ended: Promise.resolve(),
      settled: false,
    }));
    for (const entry of entries) {
      this.pending.set(entry.key, entry);
      this.deps.publish(entry, 'queued');
    }
    this.launch(fresh, entries, controller);
  }

  /**
   * Stops one file. A file still waiting its turn is reported `cancelled` at once and the chain skips it later;
   * a running one is aborted and this waits until it ended (its `.part` stays). Aborts the whole batch the key
   * is in, so callers that cancel single files queue them one batch each.
   * @returns whether the key was queued or running.
   */
  async cancelOne(key: string): Promise<boolean> {
    const entry = this.pending.get(key);
    if (entry === undefined) {
      return false;
    }
    entry.abort();
    if (entry.state === 'queued') {
      this.pending.delete(key);
      entry.settled = true;
      this.report(entry, 'cancelled');
      return true;
    }
    await entry.ended;
    return true;
  }

  /**
   * Stops the queued and running files whose `meta` `match` takes, and answers them. Each one is cancelled as by
   * {@link cancelOne}, which aborts the batch its file is in: the matching files must be queued as batches of their own
   * (the models queue one batch per file), or a file of another match would stop with them.
   */
  async cancelMatching(match: (meta: M) => boolean): Promise<QueueEntry<M>[]> {
    const hit = this.entries().filter((entry) => match(entry.meta));
    for (const entry of hit) {
      await this.cancelOne(entry.key);
    }
    return hit;
  }

  /** Aborts every batch, waits until they ended and answers the entries that were pending. */
  async cancel(): Promise<QueueEntry<M>[]> {
    const cancelled = this.entries();
    await this.abortAll();
    return cancelled;
  }

  /** Studio shutdown: aborts and waits; nothing is published afterwards. */
  async stop(): Promise<void> {
    this.halted = true;
    await this.abortAll();
  }

  private report(entry: QueueEntry<M>, state: QueueState, error?: QueueFailure): void {
    if (!this.halted) {
      this.deps.publish(entry, state, error);
    }
  }

  private progress(entry: Held<M>, update: DownloadProgress): void {
    if (entry.settled) {
      return;
    }
    entry.state = 'downloading';
    entry.received = update.received;
    entry.percent = update.percent;
    this.report(entry, 'downloading');
  }

  private finish(entry: Held<M>, outcome: DownloadOutcome): void {
    if (entry.settled) {
      return;
    }
    entry.settled = true;
    this.pending.delete(entry.key);
    if (outcome.status === 'downloaded') {
      entry.received = entry.total;
      entry.percent = 100;
      this.deps.onDownloaded?.(entry, outcome);
      this.report(entry, 'downloaded');
    } else if (outcome.status === 'failed') {
      this.deps.log.warn(
        { err: outcome.error, file: outcome.file },
        `a ${this.deps.what} download failed`,
      );
      this.report(entry, 'failed', failureOf(outcome.error));
    } else {
      this.report(entry, 'cancelled');
    }
  }

  /** Starts a batch; it ends on its own and is awaited by `cancel`, `cancelOne` and `stop`. */
  private launch(
    files: readonly QueueFile<M>[],
    entries: readonly Held<M>[],
    controller: AbortController,
  ): void {
    const batch: Promise<unknown> = this.deps
      .run({
        items: files.map(({ source, root, makeRoom }) => ({
          source,
          root,
          ...(makeRoom === undefined ? {} : { makeRoom }),
        })),
        signal: controller.signal,
        onProgress: (index, update) => {
          const entry = entries[index];
          if (entry !== undefined) {
            this.progress(entry, update);
          }
        },
        onFile: (index, outcome) => {
          const entry = entries[index];
          if (entry !== undefined) {
            this.finish(entry, outcome);
          }
        },
      })
      .catch((error: unknown) => {
        this.deps.log.error({ err: error }, `the ${this.deps.what} download queue failed`);
        for (const entry of entries) {
          entry.settled = true;
          this.pending.delete(entry.key);
        }
      })
      .finally(() => {
        this.controllers.delete(controller);
        this.running.delete(batch);
      });
    for (const entry of entries) {
      entry.ended = batch;
    }
    this.running.add(batch);
  }

  private async abortAll(): Promise<void> {
    for (const controller of this.controllers) {
      controller.abort();
    }
    await Promise.allSettled([...this.running]);
  }
}

/** An {@link ActiveDownload} with its place on the chain, so the lists of the three queues merge in the order the chain runs them. */
export interface OrderedDownload {
  readonly order: number;
  readonly download: ActiveDownload;
}

/** The lists of the queues as one, in the order the chain runs the files. */
export const inChainOrder = (...lists: readonly (readonly OrderedDownload[])[]): ActiveDownload[] =>
  lists
    .flat()
    .sort((a, b) => a.order - b.order)
    .map(({ download }) => download);

/** The four queues on the studio's one download chain, each answering the files it holds with their place on the chain. */
export interface ChainQueues {
  readonly modelFiles: { downloads(): OrderedDownload[] };
  readonly loraHub: { downloads(): OrderedDownload[] };
  readonly llmHub: { downloads(): OrderedDownload[] };
  readonly helperHub: { downloads(): OrderedDownload[] };
}

/** Every file queued or downloading on the chain, of the four queues, in the order the chain runs them (the `models.downloads` answer): the one place the queues are joined. */
export const chainDownloads = ({
  modelFiles,
  loraHub,
  llmHub,
  helperHub,
}: ChainQueues): ActiveDownload[] =>
  inChainOrder(
    modelFiles.downloads(),
    loraHub.downloads(),
    llmHub.downloads(),
    helperHub.downloads(),
  );

/**
 * The part of an `ActiveDownload` every queue shares: the file's catalog `name` (its `meta.name`), whether it waits or runs and
 * its progress. A queue adds its own identity (`target / role / variant`, or `repo / path`) in front.
 */
export const activeFieldsOf = (
  entry: QueueEntry<{ readonly name: string }>,
): Pick<ActiveDownload, 'name' | 'state' | 'received' | 'total' | 'percent'> => ({
  name: entry.meta.name,
  state: entry.state,
  received: entry.received,
  total: entry.total,
  percent: entry.percent,
});

/** The files of a hub's queue (`loras`, `llm`) as `models.downloads` lists them, with their place on the chain. */
export const hubActiveOf = <
  M extends {
    readonly repo: string;
    readonly path: string;
    readonly name: string;
    /** The adapter a LoRA file was queued for; a GGUF file has none. */
    readonly model?: string;
    /** The name the file's catalog row shows: what the downloads list names the file by. */
    readonly title?: string;
    /** The name of the model a LoRA was queued for. */
    readonly modelName?: string;
  },
>(
  queue: DownloadQueue<M>,
  catalog: 'loras' | 'llm',
): OrderedDownload[] =>
  queue.entries().map((entry) => ({
    order: entry.order,
    download: {
      catalog,
      repo: entry.meta.repo,
      path: entry.meta.path,
      ...(entry.meta.model === undefined ? {} : { model: entry.meta.model }),
      ...(entry.meta.title === undefined ? {} : { title: entry.meta.title }),
      ...(entry.meta.modelName === undefined ? {} : { modelName: entry.meta.modelName }),
      ...activeFieldsOf(entry),
    },
  }));

/**
 * A hub's queue as core's {@link HubDownloads} sees it: a file that is queued or downloading, with its progress. `keyOf`
 * is the hub's identity of a file in its queue (`lora\0repo\0path`, `llm\0repo\0path`).
 */
export const hubDownloadsOf = <M>(
  queue: DownloadQueue<M>,
  keyOf: (repo: string, path: string) => string,
): HubDownloads => ({
  stateOf: (repo, path) => {
    const entry = queue.get(keyOf(repo, path));
    if (entry === undefined) {
      return undefined;
    }
    return entry.state === 'queued'
      ? { state: 'queued' }
      : {
          state: 'downloading',
          received: entry.received,
          total: entry.total,
          percent: entry.percent,
        };
  },
});

/**
 * `bus` with a call before every publish: the hub lists use it to build their kept rows again whenever the fill, a download or an
 * install is announced, so the event a client then refetches for never meets rows older than the event.
 */
export const announcing = (
  bus: Pick<EventBus, 'publish'>,
  before: () => void,
): Pick<EventBus, 'publish'> => ({
  publish: (event) => {
    before();
    return bus.publish(event);
  },
});
