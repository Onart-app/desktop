import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeDownloadModels } from './download-models.ts';

import type { ModelSource } from '@onart/contracts';
import type { ModelDownloader, ModelDownloadRequest } from './download-ports.ts';

const source = (name: string): ModelSource => ({
  url: `https://huggingface.co/o/r/resolve/${'a'.repeat(40)}/${name}`,
  bytes: 10,
  sha256: 'b'.repeat(64),
  folder: 'vae',
});

const items = ['a.safetensors', 'b.safetensors', 'c.safetensors'].map((name) => ({
  source: source(name),
  root: 'E:\\Models',
}));

/** A downloader whose answer per file name is scripted; it records the order and the overlap. */
const scripted = (answers: Record<string, AppError | 'wait-for-abort'>) => {
  const order: string[] = [];
  let running = 0;
  let overlap = 0;
  const downloader: ModelDownloader = {
    download: async (request: ModelDownloadRequest) => {
      const name = request.source.url.slice(request.source.url.lastIndexOf('/') + 1);
      order.push(name);
      running += 1;
      overlap = Math.max(overlap, running);
      try {
        await Promise.resolve();
        const answer = answers[name];
        request.onProgress?.({ received: 5, total: 10, percent: 50 });
        if (answer === 'wait-for-abort') {
          await new Promise<void>((resolve) => {
            if (request.signal?.aborted === true) {
              resolve();
            }
            request.signal?.addEventListener('abort', () => {
              resolve();
            });
          });
          throw new AppError('CANCELLED', 'stopped');
        }
        if (answer !== undefined) {
          throw answer;
        }
        return {
          path: `E:\\Models\\vae\\${name}`,
          bytes: 10,
          resumedFrom: 0,
          sha256: 'b'.repeat(64),
        };
      } finally {
        running -= 1;
      }
    },
  };
  return { downloader, order, overlap: () => overlap };
};

describe('makeDownloadModels', () => {
  it('downloads the files one at a time, in order, and relays progress with the item index', async () => {
    const fake = scripted({});
    const progress: number[] = [];
    const done: string[] = [];
    const result = await makeDownloadModels({ downloader: fake.downloader })({
      items,
      onProgress: (index) => {
        progress.push(index);
      },
      onFile: (index, outcome) => {
        done.push(`${String(index)}:${outcome.status}`);
      },
    });

    expect(fake.order).toEqual(['a.safetensors', 'b.safetensors', 'c.safetensors']);
    expect(fake.overlap()).toBe(1);
    expect(progress).toEqual([0, 1, 2]);
    expect(done).toEqual(['0:downloaded', '1:downloaded', '2:downloaded']);
    expect(result.cancelled).toBe(false);
    expect(result.outcomes.map((outcome) => outcome.file)).toEqual([
      'a.safetensors',
      'b.safetensors',
      'c.safetensors',
    ]);
  });

  it('queues two overlapping runs so no file is written by both at once', async () => {
    const fake = scripted({});
    const run = makeDownloadModels({ downloader: fake.downloader });
    const [first, second] = await Promise.all([run({ items }), run({ items })]);

    expect(fake.overlap()).toBe(1);
    expect(fake.order).toHaveLength(6);
    expect(first.outcomes).toHaveLength(3);
    expect(second.outcomes).toHaveLength(3);
  });

  it('reports a failed file and goes on with the next one', async () => {
    const failure = new AppError('INTERNAL', 'sha mismatch', { details: { reason: 'integrity' } });
    const fake = scripted({ 'b.safetensors': failure });
    const result = await makeDownloadModels({ downloader: fake.downloader })({ items });

    expect(result.outcomes.map((outcome) => outcome.status)).toEqual([
      'downloaded',
      'failed',
      'downloaded',
    ]);
    expect(result.outcomes[1]?.error).toBe(failure);
    expect(result.cancelled).toBe(false);
  });

  it('wraps a foreign error as INTERNAL', async () => {
    const downloader: ModelDownloader = {
      download: () => Promise.reject(new Error('socket hang up')),
    };
    const result = await makeDownloadModels({ downloader })({ items: items.slice(0, 1) });

    expect(result.outcomes[0]?.error?.code).toBe('INTERNAL');
    expect(result.outcomes[0]?.error?.message).toBe('socket hang up');
  });

  it('stops the queue on abort and marks the unfinished files cancelled', async () => {
    const fake = scripted({ 'b.safetensors': 'wait-for-abort' });
    const controller = new AbortController();
    const result = await makeDownloadModels({ downloader: fake.downloader })({
      items,
      signal: controller.signal,
      onProgress: (index) => {
        if (index === 1) {
          controller.abort();
        }
      },
    });

    expect(fake.order).toEqual(['a.safetensors', 'b.safetensors']);
    expect(result.cancelled).toBe(true);
    expect(result.outcomes.map((outcome) => outcome.status)).toEqual([
      'downloaded',
      'cancelled',
      'cancelled',
    ]);
  });

  it('runs an act’s file next when catalog files wait, never cutting the file that runs', async () => {
    const fake = scripted({});
    const run = makeDownloadModels({ downloader: fake.downloader });
    let act: Promise<unknown> = Promise.resolve();
    const catalog = run({
      items,
      onProgress: (index) => {
        // the act asks while the catalog's first file runs and the other two wait
        if (index === 0) {
          act = run({ items: [{ source: source('installer.exe'), root: 'E:\\W' }], first: true });
        }
      },
    });
    await catalog;
    await act;

    expect(fake.order).toEqual([
      'a.safetensors',
      'installer.exe',
      'b.safetensors',
      'c.safetensors',
    ]);
    expect(fake.overlap()).toBe(1);
  });

  it('starts nothing when the signal is already aborted', async () => {
    const fake = scripted({});
    const controller = new AbortController();
    controller.abort();
    const result = await makeDownloadModels({ downloader: fake.downloader })({
      items,
      signal: controller.signal,
    });

    expect(fake.order).toEqual([]);
    expect(result.outcomes.map((outcome) => outcome.status)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
    ]);
  });
});
