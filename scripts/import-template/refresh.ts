/**
 * `refresh [<id>]`: rebuilds the seed entries' review facts offline. Each entry is built again by the build `import <id>` runs
 * (`buildReviewed`, `withBuildFacts`) from its stored graph and bindings, its `review.json` with the overlay, and the facts that only
 * the network gives, as the entry stores them (the files' variants and hashes, the signature, the template's hash and version, the index
 * row's words, the base repos). No network, no engine.
 */
import { FAMILY_BASES } from '../../adapters/comfy-template/src/family-bases.ts';
import { baseModelsOf, buildInputOf } from '../../packages/core/src/template-catalog/index.ts';

import { buildReviewed, reviewOf, withBuildFacts } from './import-entry.ts';
import { readSeed, writeSeed } from './write.ts';

import type { ObjectInfoFixture, TemplateEntry } from '../../packages/contracts/src/index.ts';
import type { SeedEntry } from './write.ts';

/** What a refresh needs besides the repo. */
export interface RefreshDeps {
  readonly repoDir: string;
  readonly fixture: ObjectInfoFixture;
  readonly out: (line: string) => void;
}

/** One stored entry built again from its own graph and its review. */
async function rebuildEntry(deps: RefreshDeps, stored: TemplateEntry): Promise<TemplateEntry> {
  const review = await reviewOf(deps.repoDir, stored.manifest.id);
  const input = buildInputOf(stored, review);
  const bases = await baseModelsOf(
    // no search offline: a family with no stored base and no correction keeps none
    { search: () => Promise.resolve([]), corrections: FAMILY_BASES },
    input.index,
    stored.manifest.loras?.hub?.baseModels,
  );
  const built = buildReviewed({
    ...input,
    review,
    specs: deps.fixture.specs,
    ...(bases === undefined ? {} : { bases }),
  });
  return withBuildFacts(built, stored.manifest.catalog?.signature, review, deps.out);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The paths where two JSON values differ, each as `a.b.c` (an array index in brackets); empty when they are the same. */
export function differences(stored: unknown, rebuilt: unknown, path = ''): string[] {
  if (isRecord(stored) && isRecord(rebuilt)) {
    const keys = [...new Set([...Object.keys(stored), ...Object.keys(rebuilt)])].sort();
    return keys.flatMap((key) =>
      differences(stored[key], rebuilt[key], path === '' ? key : `${path}.${key}`),
    );
  }
  if (Array.isArray(stored) && Array.isArray(rebuilt) && stored.length === rebuilt.length) {
    return stored.flatMap((one, at) => differences(one, rebuilt[at], `${path}[${String(at)}]`));
  }
  return JSON.stringify(stored) === JSON.stringify(rebuilt) ? [] : [path];
}

/** What a refresh found of one entry: the entry as it stands and as it builds, and the fields that differ. */
export interface Rebuilt {
  readonly id: string;
  readonly seed: SeedEntry;
  readonly rebuilt: TemplateEntry;
  readonly fields: readonly string[];
}

/** Rebuilds every seed entry (or the ones of `id`) in memory; throws when `id` names none. */
export async function rebuildSeed(deps: RefreshDeps, id?: string): Promise<Rebuilt[]> {
  const { entries } = await readSeed(deps.repoDir);
  const chosen = entries.filter((one) => id === undefined || one.entry.manifest.id === id);
  if (chosen.length === 0) {
    throw new Error(id === undefined ? 'the seed holds no entry' : `the seed holds no entry ${id}`);
  }
  const rebuilt: Rebuilt[] = [];
  for (const seed of chosen) {
    const entry = await rebuildEntry(deps, seed.entry);
    rebuilt.push({
      id: seed.entry.manifest.id,
      seed,
      rebuilt: entry,
      fields: differences(seed.entry, entry),
    });
  }
  return rebuilt;
}

/** Rewrites the seed entries (or the one of `id`) whose rebuild differs, through `writeSeed`; returns the ids it rewrote. */
export async function refreshSeed(deps: RefreshDeps, id?: string): Promise<string[]> {
  const found = await rebuildSeed(deps, id);
  const changed = found.filter((one) => one.fields.length > 0);
  if (changed.length === 0) {
    return [];
  }
  const { entries } = await readSeed(deps.repoDir);
  await writeSeed(
    deps.repoDir,
    entries.map((one) => {
      const hit = changed.find(
        ({ rebuilt }) =>
          rebuilt.manifest.id === one.entry.manifest.id &&
          rebuilt.graphSha256 === one.entry.graphSha256,
      );
      return hit === undefined ? one : { ...one, entry: hit.rebuilt };
    }),
  );
  changed.forEach((one) => {
    deps.out(`refreshed ${one.id}: ${one.fields.join(', ')}`);
  });
  return changed.map((one) => one.id);
}
