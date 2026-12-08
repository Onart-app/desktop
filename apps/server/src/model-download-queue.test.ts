import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { DownloadQueue, inChainOrder } from './model-download-queue.ts';

import type { QueueEntry, QueueFailure, QueueState } from './model-download-queue.ts';
import type { ModelSource } from '@onart/contracts';
import type { DownloadModels, DownloadOutcome } from '@onart/core';

type DownloadModelsRequest = Parameters<DownloadModels>[0];
import type { Logger } from 'pino';

const source = (bytes: number): ModelSource => ({
  url: `https://huggingface.co/o/r/resolve/${'a'.repeat(40)}/f.safetensors`,
  bytes,
  sha256: 'b'.repeat(64),
  folder: 'loras',
});

const log = { warn: () => undefined, error: () => undefined } as unknown as Logger;

/** What the test's `publish` saw: key, state and the failure. */
type Seen = [string, QueueState, QueueFailure | undefined];

/** A chain the test drives by hand: every batch waits until the test lets its files go. */
const harness = (recorded: string[] = []) => {
  const batches: { request: DownloadModelsRequest; end: () => void }[] = [];
  const run: DownloadModels = (request) =>
    new Promise((resolve) => {
      const end = (): void => {
        resolve({ outcomes: [], cancelled: request.signal?.aborted ?? false });
      };
      batches.push({ request, end });
      request.signal?.addEventListener('abort', end);
    });
  const seen: Seen[] = [];
  /** The whole-download figure each announcement carried: `key`, state, `received/total percent`. */
  const runs: string[] = [];
  let order = 0;
  const queue: DownloadQueue<string> = new DownloadQueue<string>({
    run,
    nextOrder: () => order++,
    log,
    what: 'test',
    // a key `owner.file` belongs to the owner before the dot
    ownerOf: (meta) => meta.split('.')[0] ?? meta,
    onDownloaded: (entry: QueueEntry<string>) => {
      recorded.push(entry.key);
    },
    publish: (entry: QueueEntry<string>, state, error) => {
      seen.push([entry.key, state, error]);
      const figure = queue.runOf(entry);
      runs.push(
        [entry.key, state, [figure.received, figure.total].join('/'), figure.percent].join(' '),
      );
    },
  });
  return { queue, batches, seen, runs };
};

const file = (key: string, bytes = 100) => ({ key, meta: key, source: source(bytes), root: 'r' });

describe('DownloadQueue (a caller-supplied key, an injected publish)', () => {
  it('queues each key once, reports progress and the end through publish', () => {
    const recorded: string[] = [];
    const { queue, batches, seen } = harness(recorded);

    queue.enqueue([file('a'), file('b'), file('a')]);
    queue.enqueue([file('a')]);

    expect(batches).toHaveLength(1);
    expect(queue.entries().map((entry) => entry.key)).toEqual(['a', 'b']);
    expect(seen).toEqual([
      ['a', 'queued', undefined],
      ['b', 'queued', undefined],
    ]);
    const { request } = batches[0] ?? { request: undefined };
    request?.onProgress?.(0, { received: 40, total: 100, percent: 40 });
    expect(queue.get('a')).toMatchObject({ state: 'downloading', received: 40, percent: 40 });
    request?.onFile?.(0, { file: 'f', status: 'downloaded' });
    expect(recorded).toEqual(['a']);
    expect(queue.has('a')).toBe(false);
    expect(seen.at(-1)).toEqual(['a', 'downloaded', undefined]);
  });

  it('says one figure for all the files of an owner: the landed bytes stay in it, another owner’s and a stopped file’s never do', () => {
    const { queue, batches, runs } = harness();

    queue.enqueue([file('m.a', 100), file('m.b', 300)]);
    queue.enqueue([file('x.c', 50)]);
    const [first, second] = batches.map(({ request }) => request);
    first?.onProgress?.(0, { received: 50, total: 100, percent: 50 });
    first?.onFile?.(0, { file: 'f', status: 'downloaded' });
    first?.onProgress?.(1, { received: 150, total: 300, percent: 50 });
    second?.onProgress?.(0, { received: 25, total: 50, percent: 50 });

    expect(runs).toEqual([
      'm.a queued 0/400 0',
      'm.b queued 0/400 0',
      'x.c queued 0/50 0',
      'm.a downloading 50/400 12',
      'm.a downloaded 100/400 25',
      'm.b downloading 250/400 62',
      'x.c downloading 25/50 50',
    ]);
    first?.onFile?.(1, { file: 'f', status: 'downloaded' });
    expect(runs.at(-1)).toBe('m.b downloaded 400/400 100');

    // the owner is idle: a new download of it starts from nothing
    queue.enqueue([file('m.d', 10)]);
    expect(runs.at(-1)).toBe('m.d queued 0/10 0');
  });

  it('puts the files of two queues in the order they joined the one chain', () => {
    const one = harness().queue;
    const other = harness().queue;

    one.enqueue([file('a')]);
    other.enqueue([file('b')]);
    one.enqueue([file('c')]);

    const ordered = (queue: typeof one) =>
      queue.entries().map(({ order, key }) => ({
        order,
        download: {
          catalog: 'llm' as const,
          repo: 'o/r',
          path: key,
          name: key,
          state: 'queued' as const,
          received: 0,
          total: 100,
          percent: 0,
          run: { received: 0, total: 100, percent: 0 },
        },
      }));
    expect(
      inChainOrder(ordered(one), ordered(other)).map((one) => 'path' in one && one.path),
    ).toEqual(['a', 'b', 'c']);
  });

  it('names a failure by the downloader’s reason slug', () => {
    const { queue, batches, seen } = harness();
    queue.enqueue([file('a')]);
    const failed: DownloadOutcome = {
      file: 'f',
      status: 'failed',
      error: new AppError('CONFLICT', 'it is there', { details: { reason: 'exists' } }),
    };

    batches[0]?.request.onFile?.(0, failed);

    expect(seen.at(-1)?.[1]).toBe('failed');
    expect(seen.at(-1)?.[2]?.reason).toBe('exists');
    expect(seen.at(-1)?.[2]?.message).toContain('damaged copy');
  });

  it('cancels a waiting file at once and a running one by aborting its batch', async () => {
    const { queue, batches, seen } = harness();
    queue.enqueue([file('a')]);
    queue.enqueue([file('b')]);
    batches[0]?.request.onProgress?.(0, { received: 1, total: 100, percent: 1 });

    expect(await queue.cancelOne('b')).toBe(true);
    expect(seen.at(-1)).toEqual(['b', 'cancelled', undefined]);
    // the chain reaches the cancelled file later: its own report is ignored
    batches[1]?.request.onFile?.(0, { file: 'f', status: 'cancelled' });
    expect(seen.filter(([key, state]) => key === 'b' && state === 'cancelled')).toHaveLength(1);

    const running = queue.cancelOne('a');
    batches[0]?.request.onFile?.(0, { file: 'f', status: 'cancelled' });
    expect(await running).toBe(true);
    expect(seen.at(-1)).toEqual(['a', 'cancelled', undefined]);
    expect(await queue.cancelOne('a')).toBe(false);
    expect(queue.entries()).toEqual([]);
  });

  it('runs onDownloaded for a file that lands after stop began, though nothing is published', async () => {
    const recorded: string[] = [];
    const { queue, batches, seen } = harness(recorded);
    queue.enqueue([file('a'), file('b')]);
    const count = seen.length;

    const stopping = queue.stop();
    batches[0]?.request.onFile?.(0, { file: 'f', status: 'downloaded' });
    batches[0]?.request.onFile?.(1, {
      file: 'g',
      status: 'failed',
      error: new AppError('INTERNAL', 'x'),
    });
    await stopping;

    expect(recorded).toEqual(['a']);
    expect(seen).toHaveLength(count);
  });

  it('publishes nothing after stop', async () => {
    const { queue, batches, seen } = harness();
    queue.enqueue([file('a')]);
    const count = seen.length;

    await queue.stop();
    batches[0]?.request.onFile?.(0, { file: 'f', status: 'cancelled' });

    expect(queue.stopped).toBe(true);
    expect(seen).toHaveLength(count);
  });
});
