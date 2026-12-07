import {
  withLoraBlock,
  withOwnSampling,
  withRecipeBlock,
  withReviewedWords,
  withSeedSizes,
  withSeedSteps,
} from '@onart/core';

import type { TemplateEntry } from '@onart/contracts';

/** Whether a stored entry takes the seed's LoRA block: it has none, or has none that reaches the text encoder and the seed's does. */
const loraBlockDue = (stored: TemplateEntry, seed: TemplateEntry): boolean =>
  stored.manifest.loras === undefined ||
  (stored.bindings.clip === undefined && seed.bindings.clip !== undefined);

/**
 * A stored entry joined with the shipped entry of the same id and graph: it keeps its version, graph and files and takes what the
 * review knows better: the LoRA block (when it lacks one), the recipes' anchors and modes, the sampler lists that suit the model, the
 * step facts (range, default, distilled count and the built-in profiles' steps), the size facts (the slider's end and the built-in profiles' long
 * sides) and the reviewed words (label, licence, rank).
 */
export const joinSeed = (stored: TemplateEntry, seed: TemplateEntry): TemplateEntry =>
  withReviewedWords(
    withSeedSizes(
      withSeedSteps(
        withOwnSampling(
          withRecipeBlock(loraBlockDue(stored, seed) ? withLoraBlock(stored, seed) : stored, seed),
          seed,
        ),
        seed,
      ),
      seed,
    ),
    seed,
  );
