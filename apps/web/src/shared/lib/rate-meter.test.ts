import { describe, expect, it } from 'vitest';

import { pushSample, RATE_MIN_SPAN_MS, RATE_WINDOW_MS, rateOf } from './rate-meter.ts';

describe('the download rate', () => {
  it('is unknown with fewer than two samples or under 2 s between them', () => {
    expect(rateOf([])).toBeNull();
    expect(rateOf([{ at: 0, bytes: 0 }])).toBeNull();
    expect(
      rateOf([
        { at: 5, bytes: 0 },
        { at: 5, bytes: 9 },
      ]),
    ).toBeNull();
    expect(
      rateOf([
        { at: 0, bytes: 0 },
        { at: RATE_MIN_SPAN_MS - 1, bytes: 9 },
      ]),
    ).toBeNull();
  });

  it('is bytes a second from the oldest sample to the newest', () => {
    expect(
      rateOf([
        { at: 0, bytes: 0 },
        { at: 2000, bytes: 4000 },
      ]),
    ).toBe(2000);
  });

  it('forgets what is older than 10 s', () => {
    let samples = pushSample([], { at: 0, bytes: 0 });
    samples = pushSample(samples, { at: 4000, bytes: 4_000_000 });
    samples = pushSample(samples, { at: RATE_WINDOW_MS + 1000, bytes: 5_000_000 });
    expect(samples.map((sample) => sample.at)).toEqual([4000, RATE_WINDOW_MS + 1000]);
    expect(rateOf(samples)).toBeCloseTo(1_000_000 / 7, 0);
  });

  it('never goes below zero', () => {
    expect(
      rateOf([
        { at: 0, bytes: 100 },
        { at: RATE_MIN_SPAN_MS, bytes: 40 },
      ]),
    ).toBe(0);
  });
});
