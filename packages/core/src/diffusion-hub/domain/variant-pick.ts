import { fitTier } from '@onart/contracts';

import { diffusionNeedMb, roleKind } from './need.ts';

import type { RoleVariants } from './need.ts';
import type { Manifest, ModelRoleSources } from '@onart/contracts';

// The variant of the big file the studio picks for this PC when the user chose none. Pure.

/** Whether the model with `role` loading `variant` (every other role its default) fits the GPU alone: the green mark. */
function fitsGpu(manifest: Manifest, role: string, variant: string, gpuTotalMb: number): boolean {
  const need = diffusionNeedMb(manifest, { [role]: variant });
  return fitTier({ needMb: need, gpuTotalMb, ramTotalMb: null }) === 'full';
}

/** Whether the card runs a file: a file with no capability floor runs anywhere, and so does any file for a card whose generation is unread. */
export const runsOn = (
  variant: ModelRoleSources['variants'][number],
  computeCap: number | null,
): boolean =>
  variant.minComputeCap === undefined || computeCap === null || computeCap >= variant.minComputeCap;

type RoleFile = ModelRoleSources['variants'][number];

/**
 * Whether the card is known to run a file: while its generation is unread (the memory figure comes first) a file with a floor never stands in
 * for another, so the pick does not move once the card is read.
 */
const knownToRun = (variant: RoleFile, computeCap: number | null): boolean =>
  variant.minComputeCap === undefined || (computeCap !== null && runsOn(variant, computeCap));

const largest = (files: readonly RoleFile[]): RoleFile | undefined =>
  files.toSorted((a, b) => b.bytes - a.bytes)[0];
const smallest = (files: readonly RoleFile[]): RoleFile | undefined =>
  files.toSorted((a, b) => a.bytes - b.bytes)[0];

/** What the pick judges a role's files against. */
interface PickCard {
  readonly computeCap: number | null;
  /** Whether the model with the role loading this variant fits the GPU alone (every variant while the memory is unread). */
  readonly fits: (variant: string) => boolean;
}

/**
 * The variant of a role the GPU's budget picks: the default if it is green and the card runs it, else the largest official green one the card is
 * known to run, else the default, or, when the card cannot run the default, the smallest official file it can.
 */
function fittedVariant(entry: ModelRoleSources, { computeCap, fits }: PickCard): string {
  const standard = entry.variants.find((variant) => variant.id === entry.default);
  const defaultRuns = standard === undefined || runsOn(standard, computeCap);
  if (defaultRuns && fits(entry.default)) {
    return entry.default;
  }
  const running = entry.variants.filter(
    (variant) => variant.origin === 'official' && knownToRun(variant, computeCap),
  );
  const best = largest(running.filter((variant) => fits(variant.id)));
  return (best ?? (defaultRuns ? undefined : smallest(running)))?.id ?? entry.default;
}

/**
 * The variant to keep in place of `fitted` when its file is not on disk, among the others of the role that are whole on disk and that the card is
 * known to run: the only one, or of several the largest that fits, else the smallest. With none, `fitted` stays (the one to download).
 */
function installedInstead(
  entry: ModelRoleSources,
  fitted: string,
  onDisk: (variant: string) => boolean,
  { computeCap, fits }: PickCard,
): string {
  if (entry.variants.length < 2 || onDisk(fitted)) {
    return fitted;
  }
  const whole = entry.variants.filter(
    (variant) => variant.id !== fitted && onDisk(variant.id) && knownToRun(variant, computeCap),
  );
  const kept =
    whole.length === 1
      ? whole[0]
      : (largest(whole.filter((variant) => fits(variant.id))) ?? smallest(whole));
  return kept?.id ?? fitted;
}

/**
 * The variant of each role the budget and the card decide for a model the user chose nothing for, as role → variant id: the manifest's default if it
 * fits the GPU (green), else the largest official variant that does, else the default. `budget` is the GPU's total memory in MiB from
 * the LAST GOOD reading (a null reading must never flip a variant once picked, x16); `null` (no reading yet) keeps every default.
 * `onDisk` (role, variant) says whether that variant's file is whole on this PC: when the fitted variant's file is not and another variant of the role
 * is, that one is kept, so a card that grew or shrank, or a download of a further variant, leaves an installed model where it was.
 * Every manifest with `sources` is picked for, a hand adapter like a catalog entry. The diffusion role is picked by fit; any other role (an
 * encoder, a VAE) keeps its default unless the card is known not to run it. An explicit choice in `models.variants` wins: the caller lays it over this
 * result. Pure.
 */
export function fitDefaultVariants(
  manifest: Manifest,
  budget: number | null,
  onDisk?: (role: string, variant: string) => boolean,
  computeCap: number | null = null,
): RoleVariants {
  const picked: Record<string, string> = {};
  for (const [role, entry] of Object.entries(manifest.sources ?? {})) {
    const standard = entry.variants.find((variant) => variant.id === entry.default);
    if (
      roleKind(manifest, role) !== 'diffusion' &&
      (standard === undefined || runsOn(standard, computeCap))
    ) {
      continue;
    }
    const card: PickCard = {
      computeCap,
      fits: (id) => budget === null || fitsGpu(manifest, role, id, budget),
    };
    const fitted = fittedVariant(entry, card);
    picked[role] =
      onDisk === undefined
        ? fitted
        : installedInstead(entry, fitted, (variant) => onDisk(role, variant), card);
  }
  return picked;
}
