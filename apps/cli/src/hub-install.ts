import { DiffusionCatalogSchema, ModelInstallResultSchema } from '@onart/contracts';

import { ask, askChange } from './studio-call.ts';

import type { StudioContext } from './studio-call.ts';

/**
 * Installs the Hugging Face repo that the id `hf-…` names in the diffusion catalog (`models.install`: its file at the commit the catalog
 * read, with the family's missing parts) and answers the names of the files queued. `undefined` for any other id, and for a repo that is
 * installed already: it is a model like the others and installs by `models.download`.
 */
export async function installHubRepo(
  ctx: StudioContext,
  id: string,
): Promise<string[] | undefined> {
  if (!id.startsWith('hf-')) {
    return undefined;
  }
  const page = await ask(ctx, 'models.catalog', DiffusionCatalogSchema, (client, options) =>
    client.models.catalog({ narrow: id, filters: { memory: 'all' } }, options),
  );
  const hub = page.items.find((row) => row.id === id && row.source === 'hub')?.hub;
  if (hub?.revision === undefined) {
    return undefined;
  }
  const { repo, revision } = hub;
  const placed = await askChange(
    ctx,
    'models.install',
    ModelInstallResultSchema,
    (client, options) => client.models.install({ repo, revision }, options),
  );
  return placed.queued.map((file) => file.name);
}
