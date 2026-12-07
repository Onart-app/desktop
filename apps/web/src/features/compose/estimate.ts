import type { GeneratedFrame } from '@onart/contracts';

/** What a finished generated frame says about how long a render takes (an imported frame never ran). */
export type TimedFrame = Pick<
  GeneratedFrame,
  'model' | 'width' | 'height' | 'steps' | 'cfg' | 'timings'
>;

/** How many recent frames the estimate is the median of. */
const SAMPLE = 12;

/** The cost a render pays per step: any cfg but 1 runs the model twice (the engine skips the negative pass at exactly 1). */
const cfgFactor = (cfg: number): number => (cfg === 1 ? 1 : 2);

const megapixels = (width: number, height: number): number => (width * height) / 1_000_000;

/**
 * Seconds per step per megapixel for `model`, the median over its most recent frames that really ran
 * (a frame answered from the cache has no run time); `null` while there is none, so the button shows
 * the count and no time. The studio sends no per-model timing, so the estimate learns from the frames
 * it already made (any cfg but 1 counts double, the area scales it).
 */
export function renderRate(frames: readonly TimedFrame[], model: string): number | null {
  const rates = frames
    .filter((frame) => frame.model === model && frame.timings.runMs > 0 && frame.steps > 0)
    .slice(0, SAMPLE)
    .map(
      (frame) =>
        frame.timings.runMs /
        1000 /
        (frame.steps * cfgFactor(frame.cfg) * megapixels(frame.width, frame.height)),
    )
    .sort((a, b) => a - b);
  if (rates.length === 0) {
    return null;
  }
  const middle = Math.floor(rates.length / 2);
  const median =
    rates.length % 2 === 1 ? rates[middle] : ((rates[middle - 1] ?? 0) + (rates[middle] ?? 0)) / 2;
  return median ?? null;
}

/** What is about to be rendered, for the estimate. */
export interface RenderPlan {
  steps: number;
  cfg: number;
  /** The profile's «Розмір»: a ratio is drawn at the pixel count of a `longSide × longSide` square. */
  longSide: number;
  /** The size on screen, when the model has size limits: its own area is rendered. */
  size?: { width: number; height: number };
  count: number;
}

/** Whole seconds the plan takes at `rate` (at least one); frames run one after another. */
export function estimateSeconds(rate: number, plan: RenderPlan): number {
  const pixels = plan.size === undefined ? plan.longSide ** 2 : plan.size.width * plan.size.height;
  const mp = pixels / 1_000_000;
  const perFrame = rate * plan.steps * cfgFactor(plan.cfg) * mp;
  return Math.max(1, Math.round(perFrame * plan.count));
}
