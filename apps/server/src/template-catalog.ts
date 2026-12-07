import { sep } from 'node:path';

import {
  makeTemplateAdapter,
  TEMPLATE_ENGINE,
  FAMILY_BASES,
  KNOB_SPLICES,
  TEMPLATE_ENTRIES,
  TEMPLATE_OBJECT_INFO,
  TEMPLATE_OVERLAY,
} from '@onart/comfy-template';
import { COMFY_TEMPLATES_VERSION, engineSamplingOf } from '@onart/contracts';
import {
  buildCatalog,
  currentEntries,
  heldVersions,
  matchKeyOf,
  servedEntries,
  unbuiltBeside,
  withDerivedMatch,
  withKnobs,
} from '@onart/core';
import { POSTPROCESS_MODELS } from '@onart/infra';

import { makeMatchLearner } from './template-matches.ts';
import { watchNodeList } from './template-node-list.ts';
import { joinSeed } from './template-seed-join.ts';
import { stopGuard } from './template-stop.ts';

import type { RemoteThumbs } from './entry-thumbs.ts';
import type {
  EngineSampling,
  Manifest,
  ModelAdapter,
  ObjectInfoFixture,
  TemplateEntry,
} from '@onart/contracts';
import type { EngineNodeList } from '@onart/infra';
import type {
  EntryStore,
  EventBus,
  FamilySearch,
  FileHeaderReader,
  InstalledHeader,
  KnownFile,
  RepoLookup,
  StoredCatalog,
  StoredMatches,
  TemplateIndexSource,
  UnbuiltRow,
  Warning,
} from '@onart/core';
import type { Logger } from 'pino';

/** A store older than this is refreshed when the catalog is read. */
export const TEMPLATE_STALE_MS = 60 * 60 * 1000;

/** After a refresh that failed (offline, Hugging Face down) the next try waits this long. */
export const TEMPLATE_RETRY_MS = 10 * 60 * 1000;

/**
 * What the catalog of templates reads from outside: PyPI's index, Hugging Face, the entries on disk and the index's pictures. Only
 * `main.ts` brings the real ones (`productionTemplates`). The network parts (`source`, `lookup`, `search`, `thumb`) are optional: a
 * door without them lists what its store holds and refreshes nothing, so a studio on a pinned port never reaches PyPI or Hugging
 * Face; without a door at all the catalog is the seed.
 */
export interface TemplateDoor {
  /** Reads the templates index; absent (or `lookup` or `search` absent), a refresh reads the store and builds nothing. */
  readonly source?: TemplateIndexSource;
  readonly lookup?: RepoLookup;
  /** Searches Hugging Face by a model family's name, to find the base whose LoRAs an entry lists. */
  readonly search?: FamilySearch;
  /** Reads the header of a model file, to tell a VAE that writes alpha; absent: none is read and no new entry offers transparency. */
  readonly header?: FileHeaderReader;
  readonly store: EntryStore;
  /** The thumbnail bytes of a template of the index, or `undefined` when it has none; absent: no picture is fetched. */
  readonly thumb?: (name: string, signal?: AbortSignal) => Promise<Uint8Array | undefined>;
  /**
   * The whole node list of the engine in a home, which the templates are converted over, with the name of the capture it is. Read
   * at a refresh and to tell whether it moved since the store was built (a read is cheap: the file is parsed once); the one captured
   * with the shipped entries otherwise.
   */
  readonly fixture?: (engineHome: string) => Promise<EngineNodeList>;
  /** The entries the catalog starts from before its first refresh; the ones that ship with the app otherwise. */
  readonly seed?: readonly TemplateEntry[];
  /** Epoch ms; the system clock otherwise. */
  readonly now?: () => number;
}

/** A door that can build the catalog from the index: all its network parts are there. */
type OnlineDoor = TemplateDoor & Required<Pick<TemplateDoor, 'source' | 'lookup' | 'search'>>;

const isOnline = (door: TemplateDoor): door is OnlineDoor =>
  door.source !== undefined && door.lookup !== undefined && door.search !== undefined;

/** What `makeTemplateCatalog` is built from. */
export interface TemplateCatalogInputs {
  /** The entries that ship with the app: the catalog before the first refresh, and the floor when nothing else is stored. */
  readonly seed: readonly TemplateEntry[];
  /** The files the post-processing models place. */
  readonly postprocess: readonly KnownFile[];
  readonly fixture: ObjectInfoFixture;
  readonly door?: TemplateDoor | undefined;
  /** The node list of the engine in force (`door.fixture` over the engine home of the moment); absent: `fixture`. */
  readonly nodeList?: (() => Promise<EngineNodeList>) | undefined;
  readonly log: Pick<Logger, 'warn' | 'info'>;
  /** Called after a refresh that changed what the store holds; never for one that failed. */
  readonly onChanged?: () => void;
  /**
   * Aborted by the studio's stop, before its database closes: no refresh or learn starts after it, and one under way stores and
   * tells nothing, so no late `onChanged` reaches a closed studio.
   */
  readonly stopping?: AbortSignal | undefined;
}

/** Whether any file of a model may be on this PC: a model root that cannot say counts as holding it. */
export type InstalledCheck = (manifest: Manifest) => Promise<boolean>;

/** The catalog of templates: the built entries as adapters, the templates not built yet, and their refresh. */
export interface TemplateCatalog {
  /** The version every entry serves as an adapter (`servedEntries`); the same array until a refresh changes it. */
  adapters(): readonly ModelAdapter[];
  /**
   * The entries those adapters are made from, with the LoRA block read from their installed files: the families a model file of the user's
   * own is matched to. The same array until a refresh changes it.
   */
  entries(): readonly TemplateEntry[];
  /**
   * The sampler and scheduler names of the engine list in force (the home's own, else the app's), the same object until the names
   * change; `undefined` when that list has none. Follows the list as the catalog is read, so a moved engine needs no restart.
   */
  sampling(): EngineSampling | undefined;
  /** Says how a refresh tells an installed entry, which stays on its version; bound once the model files are built, before any catalog read. */
  bindInstalled(check: InstalledCheck): void;
  /** The templates of the index that did not build, with their reasons. */
  unbuilt(): readonly UnbuiltRow[];
  /** The version of the templates index the entries were last built from; the pinned one before the first refresh. */
  version(): string;
  /**
   * Reads the entries the last refresh stored, from disk alone, so an installed model built at run time has its adapter from the start.
   * Never rejects: a store that cannot be read leaves the seed.
   */
  load(): Promise<void>;
  /**
   * Refreshes from the index when the store is over an hour old (ten minutes after a failed try), one refresh at a time; never at
   * boot, only when the catalog is read. Resolves when the refresh it started (or found running) ends; never rejects: a failure
   * is logged and the catalog stays as it was.
   */
  refreshIfStale(): Promise<void>;
  /**
   * Says how the header of an installed model file is read, to derive the LoRA block of a model from its own file; bound once the model
   * files are built, with the first `learnMatches` after it.
   */
  bindHeaders(read: InstalledHeader): void;
  /**
   * Reads the LoRA match block of every variant whose file is whole on this PC and has none kept yet, and stores it beside the entries.
   * Runs after the files change (a download ended, a delete, a start), one at a time with a refresh; never rejects: a failure is logged.
   * Without a door there is no store and nothing is read.
   */
  learnMatches(): Promise<void>;
  /** The pictures of the entries without a shipped thumbnail; absent without a door. */
  readonly remoteThumbs: RemoteThumbs | undefined;
}

/** The adapter of one entry. The studio's engine is a child on this machine, so its file lists use this operating system's separator. */
export const adapterOf = (entry: TemplateEntry): ModelAdapter => makeTemplateAdapter(entry, sep);

/** The knobs the entry's graph has no node for (`KNOB_SPLICES`), by its template. */
const splicesOf = (entry: TemplateEntry) =>
  KNOB_SPLICES[entry.manifest.catalog?.template?.name ?? ''];

/** The entry as it serves: with the LoRA block read from its installed file, when one was. */
const servedEntry = (entry: TemplateEntry, matches: StoredMatches): TemplateEntry =>
  withDerivedMatch(entry, matches[matchKeyOf(entry)]);

/** What the catalog serves from one stored state: the entries, their adapters (with the LoRA blocks read from installed files), the unbuilt rows. */
function viewOf(catalog: StoredCatalog) {
  const entries = servedEntries(catalog.entries, catalog.held, catalog.withdrawn);
  const served = [...entries.values()].map((entry) => servedEntry(entry, catalog.matches ?? {}));
  return {
    catalog,
    entries,
    served,
    adapters: served.map(adapterOf),
    unbuilt: unbuiltBeside(catalog.unbuilt, entries.values()),
    version: catalog.indexVersion ?? COMFY_TEMPLATES_VERSION,
    names: templateNames(entries, catalog.unbuilt),
  };
}

/** The node list a stored entry's knobs read over: the whole one a refresh reads, so a start and a refresh agree. */
const specsOf = (
  list: EngineNodeList | undefined,
  fixture: ObjectInfoFixture,
): ObjectInfoFixture['specs'] => (list?.info ?? fixture).specs;

/**
 * Every version of every entry: the stored ones win over the seed's for the same id and graph, except that one stored before entries
 * had a LoRA block, or before that block could reach the text encoder, or the anchors and modes of the recipes, takes the seed's, what suits the model and its reviewed words are always the seed's, and
 * every stored version has its knobs read from its own graph (`withKnobs`).
 */
function merged(
  seed: readonly TemplateEntry[],
  stored: StoredCatalog,
  specs: ObjectInfoFixture['specs'],
): StoredCatalog {
  const key = (entry: TemplateEntry): string => `${entry.manifest.id}/${entry.graphSha256}`;
  const have = new Set(stored.entries.map(key));
  const seeded = new Map(seed.map((entry) => [key(entry), entry]));
  return {
    ...stored,
    entries: [
      ...stored.entries.map((entry) => {
        const same = seeded.get(key(entry));
        return withKnobs(
          same === undefined ? entry : joinSeed(entry, same),
          specs,
          splicesOf(entry),
        );
      }),
      ...seed.filter((entry) => !have.has(key(entry))),
    ],
  };
}

/** The template name of each entry id (the entries' and the unbuilt ones'), for the pictures. */
function templateNames(
  entries: ReadonlyMap<string, TemplateEntry>,
  unbuilt: readonly UnbuiltRow[],
): Map<string, string> {
  const names = new Map<string, string>(unbuilt.map((row) => [row.id, row.template]));
  for (const [id, entry] of entries) {
    const name = entry.manifest.catalog?.template?.name;
    if (name !== undefined) {
      names.set(id, name);
    }
  }
  return names;
}

/** Builds the catalog from the index through `open`, on what the store holds. */
const buildFrom = async (
  { postprocess, fixture }: TemplateCatalogInputs,
  open: OnlineDoor,
  stored: StoredCatalog,
  {
    list,
    ...hears
  }: {
    list: EngineNodeList | undefined;
    note: (line: string) => void;
    warned: (template: string, warning: Warning) => void;
    isInstalled?: InstalledCheck;
  },
): Promise<StoredCatalog> =>
  buildCatalog({
    index: await open.source(),
    fixture: list?.info ?? fixture,
    lookup: open.lookup,
    search: open.search,
    ...(open.header === undefined ? {} : { header: open.header }),
    familyBases: FAMILY_BASES,
    knobSplices: KNOB_SPLICES,
    postprocess,
    stored,
    overlay: TEMPLATE_OVERLAY,
    engine: TEMPLATE_ENGINE,
    ...hears,
  });

/** Whether the stored rows can stand: built inside the hour (a build time ahead of the clock, which was set back, does not count), on the list the engine has now (a store that never named its list is taken as it is). */
const reusable = (stored: StoredCatalog, list: EngineNodeList | undefined, at: number): boolean =>
  stored.at !== undefined &&
  at >= stored.at &&
  at - stored.at < TEMPLATE_STALE_MS &&
  (list === undefined || stored.nodeList === undefined || stored.nodeList === list.id);

/** Builds the catalog again over `list` and names the list and the versions its installed entries hold. */
const rebuilt = async (
  inputs: TemplateCatalogInputs,
  open: OnlineDoor,
  stored: StoredCatalog,
  using: {
    list: EngineNodeList | undefined;
    served: ReadonlyMap<string, TemplateEntry>;
    isInstalled: InstalledCheck;
    /** Before the check is bound nothing can say a file is absent, so no stored entry is withdrawn. */
    bound: InstalledCheck | undefined;
  },
): Promise<StoredCatalog> => {
  const { list, served, isInstalled, bound } = using;
  const built = await buildFrom(inputs, open, stored, {
    list,
    note: (line) => {
      inputs.log.warn({ line }, 'the template overlay no longer matches its sources');
    },
    warned: (template, { node, class: cls, message }) => {
      inputs.log.warn(
        { template, node, class: cls },
        `the template was built with a change: ${message}`,
      );
    },
    ...(bound === undefined ? {} : { isInstalled: bound }),
  });
  return {
    ...built,
    ...(stored.matches === undefined ? {} : { matches: stored.matches }),
    ...(list === undefined ? {} : { nodeList: list.id }),
    held: await heldVersions(built.entries, served, isInstalled),
  };
};

/** What the store's bound never drops: the version each id serves and its newest. */
const keepOf = (catalog: StoredCatalog): ((entry: TemplateEntry) => boolean) => {
  const kept = [servedEntries(catalog.entries, catalog.held), currentEntries(catalog.entries)];
  return (entry) =>
    kept.some((one) => one.get(entry.manifest.id)?.graphSha256 === entry.graphSha256);
};

/** What tells two states of the store apart for a reader of the catalog. */
const fingerprint = (catalog: StoredCatalog): string =>
  JSON.stringify([
    catalog.indexVersion,
    catalog.unbuilt,
    catalog.held ?? {},
    catalog.withdrawn ?? [],
    catalog.entries.map((entry) => entry.manifest),
  ]);

/** The pictures of the templates of the index, by model id; none without a door. */
const remoteThumbsOf = (
  door: TemplateDoor | undefined,
  nameOf: (id: string) => string | undefined,
): RemoteThumbs | undefined => {
  const thumb = door?.thumb;
  return thumb === undefined
    ? undefined
    : {
        has: (id) => nameOf(id) !== undefined,
        fetch: (id, signal) => {
          const name = nameOf(id);
          return name === undefined ? Promise.resolve(undefined) : thumb(name, signal);
        },
      };
};

/** What one refresh reads of the catalog and writes back to it. */
interface RefreshHost {
  readonly inputs: TemplateCatalogInputs;
  readonly open: TemplateDoor;
  readonly lists: ReturnType<typeof watchNodeList>;
  readonly now: () => number;
  readonly isInstalled: InstalledCheck;
  readonly bound: () => InstalledCheck | undefined;
  readonly view: () => ReturnType<typeof viewOf>;
  readonly apply: (catalog: StoredCatalog) => void;
  /** Says when the next refresh is due (epoch ms). */
  readonly due: (at: number) => void;
}

/**
 * One refresh: the store read and served at once, then, when it is over an hour old or was built on another engine list, the catalog built
 * again from the index and stored. Rejects when the build or the store fails; the catalog then stays as it was.
 */
async function refreshOnce(host: RefreshHost): Promise<void> {
  const { inputs, open, lists, now, isInstalled, apply } = host;
  const list = await lists.begin();
  const stored = merged(inputs.seed, await open.store.read(), specsOf(list, inputs.fixture));
  apply(stored);
  if (!isOnline(open) || reusable(stored, list, now())) {
    if (!isOnline(open)) {
      inputs.log.info(
        'the template catalog has no index to refresh from: it lists its stored entries',
      );
    }
    apply({
      ...stored,
      held: await heldVersions(stored.entries, host.view().entries, isInstalled),
    });
    host.due((stored.at ?? 0) + TEMPLATE_STALE_MS);
    return;
  }
  const served = host.view().entries;
  const next = {
    ...(await rebuilt(inputs, open, stored, { list, served, isInstalled, bound: host.bound() })),
    at: now(),
  };
  await open.store.commit(next, keepOf(next));
  apply(next);
  host.due(now() + TEMPLATE_STALE_MS);
  if (fingerprint(next) !== fingerprint(stored)) {
    inputs.onChanged?.();
  }
  inputs.log.info(
    { entries: host.view().entries.size, unbuilt: host.view().unbuilt.length },
    'the template catalog was refreshed',
  );
}

/**
 * The catalog of templates: seeded from the entries that ship with the app, then refreshed from the templates index
 * through core's `buildCatalog`. A refresh reads the store first, so a start with no network still serves what the last refresh
 * built; a refresh that fails changes nothing. The registry reads `adapters()` at each call, so a refresh shows at the next one.
 */
export function makeTemplateCatalog(inputs: TemplateCatalogInputs): TemplateCatalog {
  const { seed, door, log } = inputs;
  const now = door?.now ?? Date.now;
  let bound: InstalledCheck | undefined;
  const isInstalled: InstalledCheck = (manifest) => bound?.(manifest) ?? Promise.resolve(false);
  let view = viewOf({ entries: seed, unbuilt: [] });
  let fromStore = false; // the view holds the store's state, not the bare seed: only then may a learn commit it
  let dueAt = 0;
  let running: Promise<void> | undefined;
  const lists = watchNodeList(inputs.nodeList, log);
  const bundled = engineSamplingOf(inputs.fixture);
  const apply = (catalog: StoredCatalog): void => {
    view = viewOf(catalog);
    fromStore = true;
    lists.built(catalog.nodeList);
  };
  const { stopped, gated, changed, kept } = stopGuard(inputs.stopping, door, inputs.onChanged);
  const learner = makeMatchLearner({
    store: kept?.store,
    state: gated(() => (fromStore ? { served: view.entries, applied: view.catalog } : undefined)),
    keep: keepOf,
    apply,
    changed,
    log,
  });

  const refresh = (open: TemplateDoor): Promise<void> =>
    refreshOnce({
      inputs: { ...inputs, onChanged: changed },
      open,
      lists,
      now,
      isInstalled,
      bound: () => bound,
      view: () => view,
      apply,
      due: (at) => {
        dueAt = at;
      },
    });

  return {
    adapters: () => view.adapters,
    entries: () => view.served,
    sampling: () => lists.sampling() ?? bundled,
    unbuilt: () => view.unbuilt,
    version: () => view.version,
    bindInstalled(check) {
      bound = check;
    },
    async load() {
      try {
        if (door !== undefined) {
          apply(merged(seed, await door.store.read(), specsOf(await lists.read(), inputs.fixture)));
        }
      } catch (error) {
        log.warn({ err: error }, 'the stored template catalog was not read');
      }
    },
    bindHeaders: learner.bind,
    learnMatches: learner.learn,
    async refreshIfStale() {
      if (kept === undefined || stopped()) {
        return;
      }
      if (running === undefined && (now() >= dueAt || (await lists.moved()))) {
        running ??= learner
          .exclusive(() => refresh(kept))
          .then(learner.learn)
          .catch((error: unknown) => {
            dueAt = now() + TEMPLATE_RETRY_MS;
            log.warn({ err: error }, 'the template catalog was not refreshed');
          })
          .finally(() => {
            running = undefined;
          });
      }
      await running;
    },
    remoteThumbs: remoteThumbsOf(door, (id) => view.names.get(id)),
  };
}

/** The files the post-processing models place, which a built entry must not shadow. */
const postprocessFiles = (): KnownFile[] =>
  POSTPROCESS_MODELS.map((model) => ({
    folder: model.source.folder,
    name: model.file,
    sha256: model.source.sha256,
    owner: 'postprocess',
  }));

/**
 * The studio's catalog of templates: seeded from the entries that ship with the app, over the node list captured with them (a refresh reads the whole one), with
 * Qwen's files and the post-processing models' kept free, and what the last refresh stored already read from disk. `door` is where it
 * refreshes from (absent: never); `engineHome` says at each read where the engine in force is, so a moved folder brings its list.
 * `stopping` is the studio's stop: once aborted the catalog starts no refresh and a running one stores and publishes nothing.
 */
export const buildTemplateCatalog = async (
  door: TemplateDoor | undefined,
  log: Pick<Logger, 'child'>,
  bus: Pick<EventBus, 'publish'>,
  { engineHome, stopping }: { engineHome: () => string; stopping?: AbortSignal },
): Promise<TemplateCatalog> => {
  const fixture = door?.fixture;
  const catalog = makeTemplateCatalog({
    seed: door?.seed ?? TEMPLATE_ENTRIES,
    postprocess: postprocessFiles(),
    fixture: TEMPLATE_OBJECT_INFO,
    door,
    nodeList: fixture === undefined ? undefined : () => fixture(engineHome()),
    log: log.child({ module: 'templates' }),
    onChanged: () => {
      bus.publish({ type: 'models.catalog-changed', data: {} });
    },
    stopping,
  });
  await catalog.load();
  return catalog;
};
