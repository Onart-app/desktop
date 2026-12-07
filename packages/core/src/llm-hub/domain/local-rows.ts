// The rows for GGUF files that no repo of the list claims: the user's own files. A row is built from the installed model alone,
// so the list shows what is on this PC even when Hugging Face knows nothing of it. Pure.

import { localHubRow } from '@onart/contracts';

import { LOCAL_OWNER, localRepoId } from '../../hub/index.ts';
import { familyOf, makerOf } from './classify.ts';

import type { LlmRowMeta } from './facets.ts';
import type { LlmHubRepo, LlmInstalled } from '@onart/contracts';

/** The model and its projector, as the size column adds them. */
const totalBytes = (model: LlmInstalled): number => model.bytes + (model.projector?.bytes ?? 0);

/** The order of two of the user's own files: by name, then by size, the biggest first (two quants of one model); the row's repo id breaks a tie. */
export const byNameThenSize = (a: LlmInstalled, b: LlmInstalled): number =>
  a.name.localeCompare(b.name) || totalBytes(b) - totalBytes(a);

/**
 * The files of his own: a model that came from no repo (`origin`) and that no row of the list claims as its quant (`claimed`, the installed ids a repo's `here`
 * names, lower case), each once, in the order of {@link byNameThenSize}.
 */
export const ownModels = (
  models: readonly LlmInstalled[],
  claimed: ReadonlySet<string>,
): LlmInstalled[] =>
  models
    .filter((model) => model.origin === undefined && !claimed.has(model.id.toLowerCase()))
    .toSorted(byNameThenSize);

/**
 * The row of a file of his own, and what the filters need besides it. `taken` holds the repo ids given so far (lower case), the list's own
 * included, so no two rows share a key.
 */
export function localRow(
  model: LlmInstalled,
  taken: Set<string>,
): { item: LlmHubRepo; meta: LlmRowMeta } {
  const repo = localRepoId(model.id, taken);
  const classify = { repo, architecture: model.architecture };
  return {
    item: localHubRow(model, repo, LOCAL_OWNER),
    meta: {
      maker: makerOf(classify),
      family: familyOf(classify),
      quants: model.quant === '' ? [] : [model.quant],
    },
  };
}
