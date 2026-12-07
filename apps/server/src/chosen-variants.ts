import { fitDefaultVariants } from '@onart/core';

import type { Manifest } from '@onart/contracts';

/** The card the fit pick is judged for: its memory and its generation (null while unread). */
export interface PickedCard {
  readonly gpuTotalMb: number | null;
  /** The NVIDIA compute capability: a file above it is never picked. */
  readonly computeCap: number | null;
}

/**
 * The variant of each role a model loads: the user's explicit choices in `models.variants` over the fit pick for this GPU
 * (`fitDefaultVariants`: the diffusion role, and a role whose default the card cannot run; the manifest defaults without a GPU reading),
 * which keeps the variant installed when the fitted one is not (a card that changed does not move an installed model off the panel).
 * A file the card cannot run (`computeCap` below its `minComputeCap`) is never the fit pick. The ONE function the submit, the warm-up,
 * the download and the files view read, so they never disagree. `whole` is the cached
 * answer about the files on disk (`makeWholeVariants`): it makes no file system call.
 */
export const chosenVariantsOf = (
  manifest: Manifest | undefined,
  explicit: Readonly<Record<string, string>> | undefined,
  card: PickedCard,
  whole: (model: string, role: string, variant: string) => boolean,
): Readonly<Record<string, string>> =>
  manifest === undefined
    ? (explicit ?? {})
    : {
        ...fitDefaultVariants(
          manifest,
          card.gpuTotalMb,
          (role, variant) => whole(manifest.id, role, variant),
          card.computeCap,
        ),
        ...explicit,
      };
