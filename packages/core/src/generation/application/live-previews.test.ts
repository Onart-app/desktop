import { describe, expect, it } from 'vitest';

import { makeFixedClock } from '../../testing/index.ts';
import { makeLivePreviews, PREVIEW_MIN_GAP_MS } from './live-previews.ts';

import type { JobId } from '@onart/contracts';

const A = 'job_aaaaaaaaaa' as JobId;
const B = 'job_bbbbbbbbbb' as JobId;
const picture = (byte: number) => ({ mime: 'image/png', bytes: new Uint8Array([byte]) });

const setup = () => {
  const clock = makeFixedClock('2026-10-17T12:00:00.000Z');
  const advance = (ms: number): void => {
    clock.set(new Date(clock.now().getTime() + ms).toISOString());
  };
  return { previews: makeLivePreviews(clock), advance };
};

describe('makeLivePreviews', () => {
  it('keeps the first preview at once and the latest after that', () => {
    const { previews, advance } = setup();

    expect(previews.get(A)).toBeUndefined();
    expect(previews.offer(A, picture(1))).toBe(1);
    expect(previews.get(A)).toEqual({ ...picture(1), revision: 1 });
    advance(PREVIEW_MIN_GAP_MS);
    expect(previews.offer(A, picture(2))).toBe(2);
    expect(previews.get(A)).toEqual({ ...picture(2), revision: 2 });
  });

  it('refuses a preview less than 500 ms after the last kept one, per job, with no timers', () => {
    const { previews, advance } = setup();
    previews.offer(A, picture(1));

    advance(PREVIEW_MIN_GAP_MS - 1);
    expect(previews.offer(A, picture(2))).toBeUndefined();
    expect(previews.get(A)?.bytes).toEqual(new Uint8Array([1]));
    expect(previews.offer(B, picture(9))).toBe(2); // another job has its own gap
    advance(1);
    expect(previews.offer(A, picture(3))).toBe(3); // the refused one did not move the gap
  });

  it('numbers the previews of all jobs from one counter that only grows', () => {
    const { previews, advance } = setup();
    const seen = [
      previews.offer(A, picture(1)),
      previews.offer(B, picture(1)),
      (advance(600), previews.offer(A, picture(2))),
      (previews.drop(A), previews.offer(A, picture(3))), // a retry of A starts fresh
    ];

    expect(seen).toEqual([1, 2, 3, 4]);
  });

  it('drops a job: the picture and its throttle are gone', () => {
    const { previews } = setup();
    previews.offer(A, picture(1));

    previews.drop(A);

    expect(previews.get(A)).toBeUndefined();
    expect(previews.offer(A, picture(2))).toBe(2); // no wait after a drop
    expect(() => {
      previews.drop(B); // an unknown job is no error
    }).not.toThrow();
  });
});
