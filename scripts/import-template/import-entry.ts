/**
 * `import <id>`: reads `entries/<id>/review.json`, converts and binds the review's template (and its extra
 * templates' loader files), pins the files on Hugging Face, builds and validates the entry, and puts it with its thumbnail into the seed
 * (`adapters/comfy-template/seed/catalog.json`). Network: PyPI for the wheels, huggingface.co for the trees.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { loadEngineObjectInfo } from '../../adapters/comfy-template/src/engine-object-info.ts';
import { KNOB_SPLICES } from '../../adapters/comfy-template/src/knob-splices.ts';
import { FAMILY_BASES } from '../../adapters/comfy-template/src/family-bases.ts';
import { TEMPLATE_OVERLAY } from '../../adapters/comfy-template/src/overlay.ts';
import {
  baseModelsOf,
  bindGraph,
  buildEntry,
  convertWorkflow,
  planRoles,
  signatureOf,
  withRecipes,
  withSignature,
} from '../../packages/core/src/template-catalog/index.ts';

import { loadKnown } from './known.ts';
import { parseReview } from './review.ts';
import { defaultsDifferences } from './survey.ts';
import { makeThumb } from './thumb.ts';
import { entryDir, putSeedEntry, readEntryJson } from './write.ts';

import type {
  FileSignature,
  ObjectInfoFixture,
  TemplateEntry,
} from '../../packages/contracts/src/index.ts';
import type {
  Bound,
  BuildInput,
  CatalogOverlay,
  FamilySearch,
  FileHeaderReader,
  RepoLookup,
  Review,
} from '../../packages/core/src/template-catalog/index.ts';
import type { TemplateStore } from './templates.ts';

/** What `import` needs besides the repo. */
export interface ImportDeps {
  readonly repoDir: string;
  readonly store: TemplateStore;
  readonly fixture: ObjectInfoFixture;
  readonly lookup: RepoLookup;
  /** Finds the base a model family stands for, for the LoRA list. */
  readonly search: FamilySearch;
  /** Reads a model file's header by Range, for the entry's architecture signature (`catalog.signature`). */
  readonly header: FileHeaderReader;
  /** A scratch folder for the shrunk thumbnail. */
  readonly scratch: string;
  readonly out: (line: string) => void;
}

/** Converts and binds one template; throws a message with the first refusal when it does not bind. */
async function bindTemplate(
  deps: ImportDeps,
  name: string,
): Promise<{ bound: Bound; sha256: string }> {
  const { ui, sha256 } = await deps.store.workflow(name);
  const converted = convertWorkflow(ui, deps.fixture);
  if (!converted.ok) {
    const lines = converted.refusals.map(
      (r) => `${r.code} ${r.class ?? ''} ${r.node ?? ''}: ${r.message}`,
    );
    throw new Error(`${name} is refused:\n  ${lines.join('\n  ')}`);
  }
  const bound = bindGraph(converted.value, deps.fixture.specs);
  if (!bound.ok) {
    throw new Error(
      `${name} is not bound: ${bound.refusals.map((r) => `${r.code}: ${r.message}`).join('; ')}`,
    );
  }
  return { bound: bound.value, sha256 };
}

/** The previously committed entry's version and graph hash, if there is one. */
async function previousOf(repoDir: string, id: string) {
  const old = (await readEntryJson(repoDir, id)) as
    | {
        manifest?: { version?: string; loras?: { hub?: { baseModels?: string[] } } };
        graphSha256?: string;
      }
    | undefined;
  return old?.manifest?.version === undefined || old.graphSha256 === undefined
    ? undefined
    : {
        version: old.manifest.version,
        graphSha256: old.graphSha256,
        hub: old.manifest.loras?.hub?.baseModels,
      };
}

/** The review of an entry: its hand-written `review.json` over the overlay row of its template, as a refresh lays them. */
export async function reviewOf(repoDir: string, id: string): Promise<Review> {
  const written = parseReview(
    JSON.parse(await readFile(join(entryDir(repoDir, id), 'review.json'), 'utf8')),
  );
  // what no source gives (the overlay row of the template) lies under the hand-written review
  const review = { ...(TEMPLATE_OVERLAY as CatalogOverlay)[written.template], ...written };
  if (review.id !== id) {
    throw new Error(`review.json says id ${review.id}, the folder is ${id}`);
  }
  return review;
}

/** `buildEntry` for the comfy engine with the adapter package's knob splices of the review's template: the one build `import` and `refresh` share. */
export function buildReviewed(input: Omit<BuildInput, 'engine' | 'splices'>): TemplateEntry {
  const splices = KNOB_SPLICES[input.review.template];
  return buildEntry({
    ...input,
    engine: 'comfy',
    ...(splices === undefined ? {} : { splices }),
  });
}

/**
 * The built entry with its architecture signature and the modes the recipes make over the engine's whole node list: the two steps after
 * `buildReviewed`, shared by `import` and `refresh`.
 */
export async function withBuildFacts(
  built: TemplateEntry,
  signature: FileSignature | undefined,
  review: Review,
  note: (line: string) => void,
): Promise<TemplateEntry> {
  // the modes the recipes make are judged over the engine's whole node list, which the reduced fixture does not hold
  return withRecipes(withSignature(built, signature), (await loadEngineObjectInfo()).specs, {
    overlay: review.modes ?? {},
    note,
  });
}

/** Runs the import of one entry; returns the written folder. */
export async function importEntry(deps: ImportDeps, id: string): Promise<string> {
  const folder = entryDir(deps.repoDir, id);
  const review = await reviewOf(deps.repoDir, id);
  const primary = await bindTemplate(deps, review.template);
  const differences = defaultsDifferences(review.template, primary.bound.proposal);
  if (differences.length > 0) {
    throw new Error(
      `${review.template}: the proposed defaults differ from the research row: ${differences.join('; ')}`,
    );
  }
  const extras = [];
  for (const name of review.extraTemplates ?? []) {
    extras.push(...(await bindTemplate(deps, name)).bound.files);
  }
  const known = await loadKnown(deps.repoDir, review.id);
  const roles = await planRoles(
    { lookup: deps.lookup, known, review },
    primary.bound.files,
    extras,
  );
  const index = deps.store.index.get(review.template);
  if (index === undefined) {
    throw new Error(`${review.template} is not in the templates index`);
  }
  const previous = await previousOf(deps.repoDir, id);
  const bases = await baseModelsOf(
    { search: deps.search, corrections: FAMILY_BASES },
    index,
    previous?.hub,
  );
  const built = buildReviewed({
    review,
    index,
    template: { name: review.template, sha256: primary.sha256 },
    bound: primary.bound,
    specs: deps.fixture.specs,
    roles,
    templatesVersion: deps.store.versionOf(review.template),
    ...(bases === undefined ? {} : { bases }),
    ...(previous === undefined ? {} : { previous }),
  });
  const signature = await signatureOf(deps.header, built, undefined);
  if (signature === undefined) {
    throw new Error(`${id}: the header of its main file could not be read for the signature`);
  }
  const entry = await withBuildFacts(built, signature, review, deps.out);
  const thumb = await makeThumb(await deps.store.thumbnail(review.template), deps.scratch);
  const ids = await putSeedEntry(deps.repoDir, { entry, thumb });
  deps.out(
    `imported ${id} v${entry.manifest.version}: ${String(Object.keys(entry.graph).length)} nodes, ${roles.map((r) => `${r.role} ×${String(r.variants.length)}`).join(', ')}; the seed lists ${ids.join(', ')}`,
  );
  return folder;
}
