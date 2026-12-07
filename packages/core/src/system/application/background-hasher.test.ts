import { describe, expect, it } from 'vitest';

import { makeBackgroundHasher } from './background-hasher.ts';

/** A task that records what became of it. A hash that waits for `release` (or for its abort) is how a multi-gigabyte file outlasts the shutdown. */
const trackedTask = (log: string[], name: string) => {
  let release!: (sha256: string) => void;
  return {
    release: (sha256: string) => {
      release(sha256);
    },
    task: {
      hash: (signal: AbortSignal) => {
        log.push(`start ${name}`);
        return new Promise<string>((resolve, reject) => {
          release = resolve;
          signal.addEventListener('abort', () => {
            reject(signal.reason as Error);
          });
        });
      },
      done: (sha256: string) => {
        log.push(`done ${name} ${sha256}`);
      },
      failed: () => {
        log.push(`failed ${name}`);
      },
    },
  };
};

describe('the background hasher', () => {
  it('stops for good: the running hash is aborted and neither stored nor failed, the queued one never starts', async () => {
    const log: string[] = [];
    const hasher = makeBackgroundHasher();
    hasher.start('a', trackedTask(log, 'a').task);
    hasher.start('b', trackedTask(log, 'b').task);
    await Promise.resolve();

    await hasher.stop();
    hasher.start('c', trackedTask(log, 'c').task);
    await hasher.settled();

    expect(log).toEqual(['start a']);
  });

  it('hashes one file at a time and stores a hash that finishes, once per key; a failure other than the stop is reported', async () => {
    const log: string[] = [];
    const hasher = makeBackgroundHasher();
    const first = trackedTask(log, 'a');
    hasher.start('a', first.task);
    hasher.start('a', trackedTask(log, 'again').task);
    hasher.start('b', {
      ...trackedTask(log, 'b').task,
      hash: () => Promise.reject(new Error('unreadable')),
    });
    await Promise.resolve();
    expect(log).toEqual(['start a']);

    first.release('sha-a');
    await hasher.settled();

    expect(log).toEqual(['start a', 'done a sha-a', 'failed b']);
  });
});
