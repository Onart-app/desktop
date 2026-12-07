/** How far back the download rate is averaged (ms): long enough to smooth the 500 ms ticks, short enough to follow a stall. */
export const RATE_WINDOW_MS = 10_000;

/** One reading of how many bytes of the run are on disk, at a time. */
export interface RateSample {
  at: number;
  bytes: number;
}

/** The least time the samples must span before a rate is claimed: two readings a few ms apart say nothing (ms). */
export const RATE_MIN_SPAN_MS = 2000;

/** Appends `sample` and drops what fell out of the window that ends at `sample.at`. */
export function pushSample(samples: readonly RateSample[], sample: RateSample): RateSample[] {
  return [...samples, sample].filter((one) => sample.at - one.at <= RATE_WINDOW_MS);
}

/** Bytes a second over the samples (oldest to newest); null with fewer than two or less than 2 s between them. */
export function rateOf(samples: readonly RateSample[]): number | null {
  const first = samples[0];
  const last = samples.at(-1);
  if (first === undefined || last === undefined || last.at - first.at < RATE_MIN_SPAN_MS) {
    return null;
  }
  return Math.max(0, ((last.bytes - first.bytes) / (last.at - first.at)) * 1000);
}
