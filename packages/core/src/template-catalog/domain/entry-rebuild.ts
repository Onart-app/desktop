/**
 * What `buildEntry` reads, read back from a stored entry: the offline half of a rebuild. The graph, bindings, files and facts that
 * only the network or the templates package could give (the variants with their hashes, the index row's words, the template's hash and
 * version) are the entry's own; the review's facts are laid over them by `buildEntry`.
 */
import { DEFAULT_DRAW_GRID } from '@onart/contracts';

import type { TemplateEntry } from '@onart/contracts';
import type { Bound, Proposal } from './bind.ts';
import type { BuildInput } from './entry-build.ts';
import type { PlannedRole } from './planned.ts';
import type { Review } from './review.ts';

/** The side the binder proposes when the latent holds no number (its own constant). */
const NATIVE_SIDE = 1024;

/** The template's own values, read from the stored graph at the bound inputs, as the binder reads them from the converted one. */
function proposalOf(stored: TemplateEntry): Proposal {
  const { graph, bindings } = stored;
  const value = (slot: { node: string; input: string } | undefined): unknown =>
    slot === undefined ? undefined : graph[slot.node]?.inputs[slot.input];
  const number = (slot: Parameters<typeof value>[0]): number | undefined => {
    const one = value(slot);
    return typeof one === 'number' ? one : undefined;
  };
  const text = (slot: Parameters<typeof value>[0]): string | undefined => {
    const one = value(slot);
    return typeof one === 'string' || typeof one === 'number' ? String(one) : undefined;
  };
  const latent = bindings.size[0];
  const side = (input: string | undefined): number =>
    number(
      latent === undefined || input === undefined ? undefined : { node: latent.node, input },
    ) ?? NATIVE_SIDE;
  return {
    // a template with no step count to bind fixes it: the entry's own default says which
    steps: number(bindings.steps) ?? stored.manifest.defaults.steps,
    cfg: number(bindings.cfg),
    sampler: text(bindings.sampler),
    scheduler: text(bindings.scheduler),
    width: side(latent?.width),
    height: side(latent?.height),
    grid: stored.manifest.limits?.multipleOf ?? DEFAULT_DRAW_GRID,
    negative: undefined,
  };
}

/** The roles of the stored `sources`, less the variants the review's `extraVariants` add (the build joins them again). */
function rolesOf(stored: TemplateEntry, extra: Review['extraVariants']): PlannedRole[] {
  return Object.entries(stored.manifest.sources ?? {}).map(([role, source]) => {
    const own = new Set((extra?.[role] ?? []).map(({ id }) => id));
    return {
      role,
      folder: source.folder,
      default: source.default,
      // a template entry's variants are all files with a url and a hash; the local-file variant belongs to entries of his own files
      variants: source.variants.filter(({ id }) => !own.has(id)) as PlannedRole['variants'],
    };
  });
}

/**
 * The inputs of `buildEntry` for a stored entry and its review, with no network: the bound graph (the stored graph and bindings less the
 * knobs the build reads again, the proposal read from the graph), the planned roles, the template's name, hash and version and the
 * index row's description and date as stored. A model with no stored list of base repos and no review LoRA block keeps the family it
 * stored, which the build would have drawn from the index row.
 */
export function buildInputOf(
  stored: TemplateEntry,
  review: Review,
): Pick<BuildInput, 'index' | 'template' | 'bound' | 'roles' | 'previous' | 'templatesVersion'> {
  const { catalog } = stored.manifest;
  if (catalog?.template === undefined) {
    throw new Error(`${stored.manifest.id}: the entry names no template it was built from`);
  }
  const bindings = Object.fromEntries(
    Object.entries(stored.bindings).filter(([key]) => key !== 'knobs'),
  ) as TemplateEntry['bindings'];
  const bound: Bound = { graph: stored.graph, bindings, proposal: proposalOf(stored), files: [] };
  const { name, sha256, version } = catalog.template;
  const family = stored.manifest.loras?.family;
  return {
    index: {
      name,
      description: catalog.description,
      ...(catalog.date === undefined ? {} : { date: catalog.date }),
      ...(family === undefined ? {} : { models: [family] }),
    },
    template: { name, sha256 },
    templatesVersion: version,
    bound,
    roles: rolesOf(stored, review.extraVariants),
    previous: { version: stored.manifest.version, graphSha256: stored.graphSha256 },
  };
}
