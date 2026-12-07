import { invalidInput } from './failure.ts';
import { paramsOfSpecs, parseAspect, parseLoraSpec, parseSeeds } from './run-input.ts';

import type { CliFailure } from './failure.ts';
import type { RunFlags } from './run-flags.ts';
import type { ImageSource } from './run-images.ts';
import type { Aspect, Author, KnobValues, LoraUse, Seeds } from '@onart/contracts';

/** Everything `onart run` could check without asking the studio. */
export interface Prepared {
  readonly projectSlug: string;
  readonly threadSlug: string;
  readonly topic: string | undefined;
  readonly model: string | undefined;
  readonly mode: string | undefined;
  readonly prompt: string;
  readonly negative: string | undefined;
  readonly refs: readonly ImageSource[];
  readonly init: ImageSource | undefined;
  readonly mask: ImageSource | undefined;
  /** The pictures of `--image name=…`, by name. */
  readonly named: Readonly<Record<string, readonly ImageSource[]>>;
  readonly author: Author;
  readonly flags: RunFlags;
}

/** What the options give the request's shape: LoRAs, seeds and the aspect (the part a saved profile fills in). */
export interface Shape {
  readonly loras: readonly LoraUse[];
  /** The model's own knobs (`--param`). */
  readonly params: KnobValues | undefined;
  readonly seeds: Seeds | undefined;
  readonly aspect: Aspect | undefined;
}

/**
 * Checks the options that shape the request.
 * @throws {RangeError} for a malformed `--lora`, `--seed` / `--count` or `--aspect` / `--width` / `--height`.
 */
export const shapeOf = (flags: RunFlags): Shape => ({
  loras: (flags.lora ?? []).map(parseLoraSpec),
  params: paramsOfSpecs(flags.param),
  seeds: parseSeeds(flags.seed, flags.count),
  aspect: parseAspect(flags),
});

/** `prepared` with other options (a saved profile's values layered in): its shape is checked again, its texts and images stay. */
export function withFlags(prepared: Prepared, flags: RunFlags): (Prepared & Shape) | CliFailure {
  try {
    return { ...prepared, ...shapeOf(flags), flags };
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
}
