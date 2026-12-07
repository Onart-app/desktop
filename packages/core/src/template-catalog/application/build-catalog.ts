import { cardOf, idOf, nameHash, reviewOf } from '../domain/derive.ts';
import { buildEntry, withKnobs } from '../domain/entry-build.ts';
import { FileRefusal, parseTemplateUrl, pinFile } from '../domain/files.ts';
import { knownFiles } from '../domain/known.ts';
import { recipeOptionsOf, requireWholeNodeList, withRecipes } from '../domain/recipe-modes.ts';
import { readFileHeader } from '../domain/signature.ts';
import { mainModelOf } from '../domain/ui.ts';
import {
  DENIED_OWNERS,
  hasImageLoader,
  isOpenImageTemplate,
  takesImage,
} from '../domain/select.ts';
import { fileReason, shapeReason } from '../domain/unbuilt.ts';
import { vaeWritesAlpha } from './alpha.ts';
import { baseModelsOf } from './bases.ts';
import { bindTemplate, graphIssues } from './bind-template.ts';
import { currentEntries, servedEntries } from './versions.ts';
import { fileEntry } from './file-entry.ts';
import { entryKey, joinedIn } from './join-entries.ts';
import { planRoles } from './plan.ts';
import { signatureOf } from './signature.ts';

import type { Bound, BoundFile } from '../domain/bind.ts';
import type { Reason } from '../domain/cause.ts';
import type { Warning } from '../domain/convert-context.ts';
import type { TemplateRefusal } from './bind-template.ts';
import type { KnownFile, RepoView } from '../domain/files.ts';
import type { IndexEntry } from '../domain/index-entry.ts';
import type { KnobSplice } from '../domain/knobs.ts';
import type { OwnedManifest } from '../domain/known.ts';
import type { CatalogOverlay, Review } from '../domain/review.ts';
import type { UnbuiltRow } from '../domain/unbuilt-row.ts';
import type {
  FamilySearch,
  FileHeaderReader,
  RepoLookup,
  StoredCatalog,
  TemplateIndex,
} from './ports.ts';
import type { FileSignature, Manifest, ObjectInfoFixture, TemplateEntry } from '@onart/contracts';

/** What a build reads. */
export interface CatalogBuildDeps {
  readonly index: TemplateIndex;
  /** The engine's node list: a class outside it means a newer engine. */
  readonly fixture: ObjectInfoFixture;
  readonly lookup: RepoLookup;
  /** The files the post-processing models place. */
  readonly postprocess: readonly KnownFile[];
  /** What the store holds now. */
  readonly stored: StoredCatalog;
  /** What no source gives, by template name; the adapter package holds it, since it names models. */
  readonly overlay: CatalogOverlay;
  /** The engine kind the entries run on. */
  readonly engine: string;
  /**
   * Whether the files of a stored entry are on this PC. A stored entry the engine can no longer run stays listed only when they are;
   * absent: every stored entry stays.
   */
  readonly isInstalled?: (manifest: Manifest) => Promise<boolean>;
  /** Finds the Hugging Face repo a model family stands for, for the LoRA list. */
  readonly search: FamilySearch;
  /** The answers of that search to correct, by family name; the adapter package holds it, like the overlay. */
  readonly familyBases: Readonly<Record<string, readonly string[]>>;
  /** The knobs a template's graph has no node for, by template name, then knob name (`KnobSplice`); the adapter package holds it, like the overlay. */
  readonly knobSplices: Readonly<Record<string, Readonly<Record<string, KnobSplice>>>>;
  /**
   * Hears a line about an overlay that no longer matches the sources (a sibling it skips that is gone, an extra template that does not
   * bind): the overlay then improves nothing and the build goes on. Absent: unheard.
   */
  readonly note?: (line: string) => void;
  /**
   * Hears what the converter changed to build a template (saved values dropped, an unlisted choice replaced), once per template and
   * warning of a build. Absent: unheard.
   */
  readonly warned?: (template: string, warning: Warning) => void;
  /**
   * Reads the header of a model file, to tell a VAE that writes an alpha channel: such an entry offers a transparent background. Absent:
   * no header is read, a new entry offers none and a stored one keeps what it had. It also reads the header of each entry's main file,
   * for its architecture signature (`catalog.signature`), once per file: a stored entry of the same file keeps its own.
   */
  readonly header?: FileHeaderReader;
}

/** An entry's place in the store: its id and the hash of its graph. */

/** Hugging Face or the network did not answer: the one failure that rejects a whole build, unlike a template's own fault. */
class SourceFailure extends Error {}

/** A lookup that reads each repo once per build; a failure that is not a refusal of the repo becomes a {@link SourceFailure}. */
const memo = (lookup: RepoLookup): RepoLookup => {
  const seen = new Map<string, Promise<RepoView>>();
  return (id) => {
    let view = seen.get(id);
    if (view === undefined) {
      view = lookup(id).catch((error: unknown) => {
        throw error instanceof FileRefusal ? error : new SourceFailure('', { cause: error });
      });
      seen.set(id, view);
    }
    return view;
  };
};

/** A search that asks about each family once per build; a failure becomes a {@link SourceFailure}. */
const searchMemo = (search: FamilySearch): FamilySearch => {
  const seen = new Map<string, ReturnType<FamilySearch>>();
  return (family) => {
    let hits = seen.get(family);
    if (hits === undefined) {
      hits = search(family).catch((error: unknown) => {
        throw new SourceFailure('', { cause: error });
      });
      seen.set(family, hits);
    }
    return hits;
  };
};

/** The owner of a template file's repo, or `undefined` for a URL off Hugging Face. */
const ownerOf = (file: BoundFile): string | undefined => {
  try {
    return parseTemplateUrl(file.url).repo.split('/')[0];
  } catch {
    // A URL off Hugging Face has no owner here; planning the files refuses it with its own reason.
    return undefined;
  }
};

/** Whether a row is an open image template to list; a workflow too broken to tell is not, and no other template pays for it. */
function isCandidate(deps: CatalogBuildDeps, row: IndexEntry): boolean {
  try {
    const workflow = deps.index.workflow(row.name);
    return workflow !== undefined && isOpenImageTemplate(row, workflow.ui, deps.fixture);
  } catch {
    return false; // nothing says what kind of template it is, so there is no row to show
  }
}

/** Whether a template loads a picture: it is built after the others, so the entries it may join are made first. */
const takesPictures = (deps: CatalogBuildDeps, row: IndexEntry): boolean =>
  hasImageLoader(deps.index.workflow(row.name)?.ui);

/** The template rows to build, most used first, and the place of each by use; the ones that load a picture come last. */
function selected(deps: CatalogBuildDeps): { rows: IndexEntry[]; place: Map<string, number> } {
  const rows = deps.index.entries.filter((row) => isCandidate(deps, row));
  rows.sort((a, b) => (b.usage ?? 0) - (a.usage ?? 0) || (a.name < b.name ? -1 : 1));
  const place = new Map(rows.map((row, at) => [row.name, at]));
  const last = rows.filter((row) => takesPictures(deps, row));
  return { rows: [...rows.filter((row) => !last.includes(row)), ...last], place };
}

/** What building the entries so far shares. */
interface Run {
  readonly deps: CatalogBuildDeps;
  readonly lookup: RepoLookup;
  readonly search: FamilySearch;
  readonly current: ReadonlyMap<string, TemplateEntry>;
  readonly made: Map<string, TemplateEntry>;
  /** Stored entries whose graph is unchanged and whose LoRA block is not, by id and graph hash: the new one takes their place. */
  readonly refreshed: Map<string, TemplateEntry>;
  /** Which template holds each id: the overlay's and the stored entries' first, then each derived one as it is first seen. */
  readonly holders: Map<string, string>;
}

/** Who holds each id before a build: the overlay's templates and the stored entries. */
const holdersOf = (
  overlay: CatalogOverlay,
  current: ReadonlyMap<string, TemplateEntry>,
): Map<string, string> =>
  new Map([
    ...Object.entries(overlay).map(([name, row]): [string, string] => [row.id, name]),
    ...[...current].flatMap(([id, entry]): [string, string][] => {
      const name = entry.manifest.catalog?.template?.name;
      return name === undefined ? [] : [[id, name]];
    }),
  ]);

/** The most of a derived id kept in front of a name's hash, so the id stays within the model id's bound. */
const CLASH_PREFIX = 55;

/**
 * The id of a template: the overlay's, else derived from its name. A derived id another template holds gets the name's hash, so a new
 * template never becomes a new version of somebody else's model; the holder of an id stays stored, so the answer does not move.
 */
function idFor(run: Run, name: string): string {
  const pinned = run.deps.overlay[name]?.id;
  if (pinned !== undefined) {
    return pinned;
  }
  const id = idOf(name);
  const holder = run.holders.get(id);
  if (holder !== undefined && holder !== name) {
    return `${id.slice(0, CLASH_PREFIX)}-${nameHash(name)}`;
  }
  run.holders.set(id, name);
  return id;
}

/** What a template needs to be built, once it converts, binds and is not denied. */
interface Prepared {
  readonly overlay: Omit<Review, 'template'> | undefined;
  readonly bound: Bound;
  readonly sha256: string;
  /** The loader files of the overlay's extra templates. */
  readonly extras: readonly BoundFile[];
  /** The Hugging Face repo that stands for the model. */
  readonly card: string;
}

/** A step that goes on with a value, or stops with the reason (`undefined`: left out without a row). */
type Step<T> =
  { readonly ok: true; readonly value: T } | ({ readonly ok: false } & Partial<TemplateRefusal>);

/** Converts and binds a template and its overlay's extra templates; stops with the reason, or silently for a denied owner. */
function prepare(deps: CatalogBuildDeps, row: IndexEntry): Step<Prepared> {
  const overlay = deps.overlay[row.name];
  const primary = bindTemplate(deps.index, deps.fixture, row.name);
  if (!primary.ok) {
    return primary;
  }
  const { bound, sha256 } = primary;
  primary.warnings.forEach((warning) => deps.warned?.(row.name, warning));
  if (bound.files.some((file) => DENIED_OWNERS.includes(ownerOf(file) ?? ''))) {
    return { ok: false };
  }
  const extras: BoundFile[] = [];
  for (const name of overlay?.extraTemplates ?? []) {
    const extra = bindTemplate(deps.index, deps.fixture, name);
    if (extra.ok) {
      extras.push(...extra.bound.files);
    } else {
      deps.note?.(`the extra template ${name} of ${row.name} does not bind: ${extra.reason.text}`);
    }
  }
  const card = overlay?.card ?? cardOf(bound.files);
  return card === undefined
    ? { ok: false, reason: fileReason(new FileRefusal('foreign-url', 'no file on Hugging Face')) }
    : { ok: true, value: { overlay, bound, sha256, extras, card } };
}

/** Plans the files and makes the entry of a prepared template; a new version goes into `run.made`. */
async function makeEntry(run: Run, row: IndexEntry, place: number, one: Prepared): Promise<void> {
  const { deps, lookup, current, made } = run;
  const { overlay, bound, sha256, extras, card } = one;
  // The card is read for the licence only: a card that is gone leaves the licence unknown, it is not a reason to refuse.
  const view = await lookup(card).catch((error: unknown) => {
    if (error instanceof SourceFailure) {
      throw error;
    }
    return undefined;
  });
  const review: Review = {
    ...reviewOf({ row, card, view, proposal: bound.proposal, place }),
    id: idFor(run, row.name),
    ...overlay,
    template: row.name,
  };
  // every stored version: an installed entry may hold an older one, whose files stay on the disk
  const owned: OwnedManifest[] = [...deps.stored.entries, ...made.values()].map((entry) => ({
    manifest: entry.manifest,
    owner: entry.manifest.id,
  }));
  const known = knownFiles(owned, deps.postprocess, review.id);
  const roles = await planRoles(
    { lookup, known, review, ...(deps.note === undefined ? {} : { note: deps.note }) },
    bound.files,
    extras,
  );
  const previous = current.get(review.id);
  const bases = await baseModelsOf(
    { search: run.search, corrections: deps.familyBases },
    row,
    previous?.manifest.loras?.hub?.baseModels,
  );
  const alpha = await vaeWritesAlpha(deps.header, roles);
  const entry = buildEntry({
    review,
    engine: deps.engine,
    index: row,
    template: { name: row.name, sha256 },
    bound,
    roles,
    templatesVersion: deps.index.version,
    alpha: alpha === true,
    specs: deps.fixture.specs,
    ...(deps.knobSplices[row.name] === undefined ? {} : { splices: deps.knobSplices[row.name] }),
    ...(bases === undefined ? {} : { bases }),
    ...(previous === undefined
      ? {}
      : { previous: { version: previous.manifest.version, graphSha256: previous.graphSha256 } }),
  });
  if (previous === undefined && takesImage(entry.graph) && joinedIn(run, entry)) {
    return;
  }
  // a new version of a file already read takes that signature; a stored entry of an unchanged graph takes it as a fact about its files
  fileEntry(run, previous, entry, {
    alpha,
    signature: await signatureOf(deps.header, entry, previous),
  });
}

/** The reason of a template's own failure, whatever it threw; a failure of the source is thrown again and rejects the build. */
function reasonOf(error: unknown): Reason {
  if (error instanceof SourceFailure) {
    throw error.cause;
  }
  return error instanceof FileRefusal ? fileReason(error) : shapeReason();
}

/** Builds one template: a new version goes into `run.made`; returns why it does not build, or `undefined` for none (a denied owner has no row). */
async function buildOne(
  run: Run,
  row: IndexEntry,
  place: number,
): Promise<TemplateRefusal | undefined> {
  try {
    const prepared = prepare(run.deps, row);
    if (!prepared.ok) {
      const { reason, engine } = prepared;
      return reason === undefined ? undefined : { reason, ...(engine === true ? { engine } : {}) };
    }
    await makeEntry(run, row, place, prepared.value);
    return undefined;
  } catch (error) {
    return { reason: reasonOf(error) };
  }
}

/**
 * The signature of the main file of a template the engine cannot run yet, read from its header over Hugging Face: a file of the user's
 * with the same signature is that family's, waiting for the engine. `undefined` when the template names no file there, the file is
 * gated or no safetensors, or nothing answers; the row then says only why the template waits.
 */
async function waitingSignature(run: Run, row: IndexEntry): Promise<FileSignature | undefined> {
  const { header, index } = run.deps;
  const ui = index.workflow(row.name)?.ui;
  const model = header === undefined || ui === undefined ? undefined : mainModelOf(ui);
  if (header === undefined || model === undefined) {
    return undefined;
  }
  try {
    const { repo, revision, path } = parseTemplateUrl(model.url);
    const { sha256 } = pinFile(await run.lookup(repo), path);
    return readFileHeader(await header({ repo, revision, path, sha256 }))?.signature;
  } catch {
    // The file is no safetensors, is gated or is gone, or Hugging Face did not answer: the row keeps its reason without the family
    return undefined;
  }
}

/**
 * The ids to withdraw: a stored entry whose template the engine refuses now (`refused`, by template name), whose own graph it refuses too,
 * with no file of any version on this PC. Such a template reads as an unbuilt row. One with files here stays, so what is installed keeps
 * working; the entry itself stays in the store, since the next refresh may judge it otherwise.
 */
async function unrunnableIds(
  entries: readonly TemplateEntry[],
  refused: ReadonlySet<string>,
  { isInstalled, fixture }: CatalogBuildDeps,
): Promise<string[]> {
  if (isInstalled === undefined || refused.size === 0) {
    return [];
  }
  const gone: string[] = [];
  for (const entry of currentEntries(entries).values()) {
    const name = entry.manifest.catalog?.template?.name;
    if (
      name !== undefined &&
      refused.has(name) &&
      graphIssues(entry.graph, Object.values(entry.bindings.files), fixture).length > 0
    ) {
      const versions = entries.filter((one) => one.manifest.id === entry.manifest.id);
      const here = await Promise.all(versions.map((one) => isInstalled(one.manifest)));
      if (!here.includes(true)) {
        gone.push(entry.manifest.id);
      }
    }
  }
  return gone;
}

/**
 * Builds the catalog from the templates index: every open text-to-image template is converted over the engine's node
 * list, bound, its files pinned on Hugging Face, and made into an entry with the overlay laid over what the sources give. A template
 * whose graph hash is the stored one keeps the stored entry and takes only the new LoRA block (`withLoraBlock`), what suits it (`withOwnSampling`), what its VAE says of transparency
 * (`withTransparency`) and the files it lacked (`withMissingRoles`); every stored version has its knobs read again from its own graph (`withKnobs`); a changed graph is a new version beside the old. One that does not build is
 * an `unbuilt` row with its reason, unless an entry of it is stored. A stored entry the engine can no longer run (a class it lacks, a
 * graph it refuses) is `withdrawn` for an unbuilt row unless its files are on this PC (`isInstalled`); then it stays, and the row
 * keeps the reason. Every stored version takes the anchors and modes of its own graph (`withRecipes`): one held for its files, or whose
 * template no longer builds, too. A Hugging Face or network failure, or a node list that is not the engine's whole one, rejects the
 * whole build, so the caller stores nothing then. Pure over its ports; stores nothing itself.
 */
export async function buildCatalog(deps: CatalogBuildDeps): Promise<StoredCatalog> {
  requireWholeNodeList(deps.fixture.specs);
  const current = currentEntries(deps.stored.entries);
  const run: Run = {
    deps,
    lookup: memo(deps.lookup),
    current,
    search: searchMemo(deps.search),
    made: new Map(),
    refreshed: new Map(),
    holders: holdersOf(deps.overlay, current),
  };
  const unbuilt: UnbuiltRow[] = [];
  const engineRefused = new Set<string>();
  const { rows, place } = selected(deps);
  for (const row of rows) {
    const refusal = await buildOne(run, row, place.get(row.name) ?? 0);
    if (refusal !== undefined) {
      if (refusal.engine === true) {
        engineRefused.add(row.name);
      }
      const signature = refusal.engine === true ? await waitingSignature(run, row) : undefined;
      unbuilt.push({
        id: idFor(run, row.name),
        template: row.name,
        title: row.title ?? row.name,
        ...{ reason: refusal.reason.text, cause: refusal.reason.cause },
        ...(row.date === undefined ? {} : { date: row.date }),
        ...(signature === undefined ? {} : { signature }),
      });
    }
  }
  const entries = [
    ...deps.stored.entries.map((entry) =>
      withRecipes(
        withKnobs(
          run.refreshed.get(entryKey(entry)) ?? entry,
          deps.fixture.specs,
          deps.knobSplices[entry.manifest.catalog?.template?.name ?? ''],
        ),
        deps.fixture.specs,
        recipeOptionsOf(deps, entry),
      ),
    ),
    ...run.made.values(),
  ];
  const withdrawn = await unrunnableIds(entries, engineRefused, deps);
  const listed = new Set(
    [...servedEntries(entries, {}, withdrawn).values()].map(
      (entry) => entry.manifest.catalog?.template?.name,
    ),
  );
  // An entry kept for the files that are here still names the reason the engine cannot run it now.
  return {
    entries,
    unbuilt: unbuilt.filter((one) => !listed.has(one.template) || engineRefused.has(one.template)),
    indexVersion: deps.index.version,
    ...(withdrawn.length === 0 ? {} : { withdrawn }),
  };
}
