import { fitTier } from '@onart/contracts';

import { isCatalogManifest } from './catalog-row.ts';
import { diffusionNeedMb, roleKind } from './need.ts';
import { fitDefaultVariants } from './variant-pick.ts';

import type { CatalogManifest, MemoryBudget } from './catalog-row.ts';
import type { RoleVariants } from './need.ts';
import type { FitTier, Manifest, ModelFit } from '@onart/contracts';

// How the local diffusion models run on a PC: for each, the variant of its big file this PC gets (the variant pick) and how that
// variant fits the memory the PC offers. The tier of the hardware report is made of these. Pure.

/** One role of a manifest's `sources`. */
type RoleSources = NonNullable<Manifest['sources']>[string];

/** The role whose variants are the model's quantisations: the diffusion weights, else the checkpoint. */
const bigRoleOf = (manifest: CatalogManifest): { role: string; entry: RoleSources } | undefined => {
  const roles = Object.entries(manifest.sources ?? {});
  const named = (kind: string) => roles.find(([role]) => roleKind(manifest, role) === kind);
  const found = named('diffusion') ?? named('checkpoint');
  return found === undefined ? undefined : { role: found[0], entry: found[1] };
};

/**
 * The variant of each role a model loads on a GPU of `gpuTotalMb` (null: no reading): the one owner of the pick the judgement
 * names. The studio passes the function a job loads by (the user's choices, the files on disk, the fit pick); alone, the fit pick.
 */
type VariantsOf = (manifest: Manifest, gpuTotalMb: number | null) => RoleVariants;

/**
 * How `manifest` runs on `budget`: the variant `variantsOf` gives this PC (what a job loads) and how that variant fits the GPU,
 * with RAM's help (`partial`) or not at all. Without a GPU budget nothing can be judged: the variant stands for it, `unknown`.
 * Undefined for a manifest with no big file.
 */
function bestFit(
  manifest: CatalogManifest,
  budget: MemoryBudget,
  variantsOf: VariantsOf,
): ModelFit | undefined {
  const big = bigRoleOf(manifest);
  if (big === undefined) {
    return undefined;
  }
  const model = manifest.id;
  const chosen = variantsOf(manifest, budget.gpuTotalMb);
  const variant = chosen[big.role] ?? big.entry.default;
  if (budget.gpuTotalMb === null) {
    return { model, variant, fit: 'unknown' };
  }
  const fit: FitTier = fitTier({
    needMb: diffusionNeedMb(manifest, chosen),
    gpuTotalMb: budget.gpuTotalMb,
    ramTotalMb: budget.ramTotalMb,
  });
  return { model, variant, fit };
}

/**
 * How each local diffusion model (a manifest of the catalog) runs on `budget`, in the manifests' order. `variantsOf` names the
 * files each loads (the fit pick when absent).
 */
export function localModelFits(
  manifests: readonly Manifest[],
  budget: MemoryBudget,
  variantsOf: VariantsOf = (manifest, gpuTotalMb) => fitDefaultVariants(manifest, gpuTotalMb),
): readonly ModelFit[] {
  return manifests
    .filter(isCatalogManifest)
    .map((manifest) => bestFit(manifest, budget, variantsOf))
    .filter((fit) => fit !== undefined);
}
