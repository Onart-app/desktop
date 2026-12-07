import { TEMPLATE_ENGINE, TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { rowAdapters } from '@onart/fal';
import { stubAdapter } from '@onart/stub';
import { AppError, engineSamplingOf } from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';

import { adapterOf } from './template-catalog.ts';

import type { RuntimeLayout } from './runtime-layout.ts';
import type { TemplateCatalog } from './template-catalog.ts';
import type { ModelAdapter } from '@onart/contracts';
import type { AdapterRegistry, EngineRegistry } from '@onart/core';

/** The engine kind of the test stub: its model is never the default, and no procedure runs on it while a real model is registered. */
export const STUB_ENGINE = 'stub';

/** The adapters written by hand: only the no-GPU stub, in a dev build; every real model is a catalog entry. */
const handAdapters = (layout: Pick<RuntimeLayout, 'mode'>): readonly ModelAdapter[] =>
  layout.mode === 'packaged' ? [] : [stubAdapter];

/** The sampler and scheduler names of the app's own node list, which every model of that engine offers beside the ones that suit it. */
const ENGINE_SAMPLING = engineSamplingOf(TEMPLATE_OBJECT_INFO);
/** The names an engine kind offers by the app's own list: what a studio with no catalog of its own reads (a test's). */
export const samplingOf = (engine: string) =>
  engine === TEMPLATE_ENGINE ? ENGINE_SAMPLING : undefined;

/** What the registry reads of the catalog: the entries, and the names of the engine list in force. */
type Templates = Pick<TemplateCatalog, 'adapters' | 'sampling'>;

/** The entries that ship with the app, as adapters: the catalog of templates before it has refreshed, and in a studio that never does. */
const SHIPPED_ADAPTERS = TEMPLATE_ENTRIES.map(adapterOf);
const SHIPPED: Templates = { adapters: () => SHIPPED_ADAPTERS, sampling: () => ENGINE_SAMPLING };

/**
 * The adapter registry: the hand adapters, then one adapter per catalog entry of the «Дифузія» catalog, Qwen
 * among them, which `models.list` shows once its files are here. The entries are read from `templates` at each call, so a refresh of
 * the catalog shows at the next one. The no-GPU stub is a model for tests and a dev
 * build only: an installed app does not list it.
 */
export const buildAdapterRegistry = (
  layout: Pick<RuntimeLayout, 'mode'>,
  templates: Templates = SHIPPED,
): AdapterRegistry => withRemote(withTemplates(handAdapters(layout), templates));

/** The models that run on a provider's server: one registry, made once (its rows are data). `models.list` shows them only while the provider's key is stored. */
const REMOTE_ADAPTERS = makeAdapterRegistry(rowAdapters());

/** `base`, then the remote models: a request naming one reaches the submit (which refuses it with no key) whether or not it is listed. */
export const withRemote = (base: AdapterRegistry): AdapterRegistry => ({
  get: (model) => base.get(model) ?? REMOTE_ADAPTERS.get(model),
  list: () => [...base.list(), ...REMOTE_ADAPTERS.list()],
});

/** The adapters of the models a provider's own catalog lists, read at each call: the slot the engines fill once they are built. */
export interface RemoteModels {
  adapters: () => readonly ModelAdapter[];
}

/** What two lists of adapters make together, made again only when either answers another array. */
export const joinedAdapters = (
  first: () => readonly ModelAdapter[],
  second: () => readonly ModelAdapter[],
): (() => readonly ModelAdapter[]) => {
  let seen: [readonly ModelAdapter[], readonly ModelAdapter[]] | undefined;
  let joined: readonly ModelAdapter[] = [];
  return () => {
    const now: [readonly ModelAdapter[], readonly ModelAdapter[]] = [first(), second()];
    if (seen?.[0] !== now[0] || seen[1] !== now[1]) {
      seen = now;
      joined = [...now[0], ...now[1]];
    }
    return joined;
  };
};

/**
 * The registry a studio runs: the one a test or the world gave (with the catalog's entries joined when it has a catalog door of its
 * own), else the real one; then the model files of the user's own, read at each call like the entries are, whichever
 * registry it is.
 */
export const registryOf = (
  given: AdapterRegistry | undefined,
  layout: Pick<RuntimeLayout, 'mode'>,
  templates: Templates,
  own: {
    /** Whether the studio has a catalog door of its own (the entries are joined into a registry a test gave). */
    hasDoor: boolean;
    /** The adapters of the user's own model files. */
    locals: () => readonly ModelAdapter[];
  },
): AdapterRegistry => {
  const base =
    given === undefined
      ? buildAdapterRegistry(layout, templates)
      : own.hasDoor
        ? withTemplates(given.list(), templates)
        : given;
  return withLocals(base, own.locals, templates);
};

/**
 * `base` and the adapters of the user's own model files, made again only when `locals` answers another array. A model of his own never
 * shares an id with one of `base` (its id starts with `local-`), so `base` keeps whatever it held.
 */
const withLocals = (
  base: AdapterRegistry,
  locals: () => readonly ModelAdapter[],
  templates: Pick<Templates, 'sampling'>,
): AdapterRegistry => {
  let seen: readonly ModelAdapter[] = [];
  let seenNames: ReturnType<Templates['sampling']>;
  let own = makeAdapterRegistry([], samplingOf);
  const current = (): AdapterRegistry => {
    const list = locals();
    const names = templates.sampling();
    if (list !== seen || names !== seenNames) {
      seen = list;
      seenNames = names;
      own = makeAdapterRegistry(list, (engine) => (engine === TEMPLATE_ENGINE ? names : undefined));
    }
    return own;
  };
  return {
    get: (model) => base.get(model) ?? current().get(model),
    list: () => [...base.list(), ...current().list()],
  };
};

/**
 * `hand` first, then the catalog's entries read at each call (`buildAdapterRegistry` without the choice of the hand adapters), the
 * registry made again when the entries or the names of the engine list change. An id `hand` already holds is not listed twice (a
 * registry a test gave may hold entries the catalog serves too).
 */
const withTemplates = (hand: readonly ModelAdapter[], templates: Templates): AdapterRegistry => {
  const taken = new Set(hand.map((adapter) => adapter.manifest.id));
  let seen: readonly ModelAdapter[] | undefined;
  let seenNames: ReturnType<Templates['sampling']>;
  let registry = makeAdapterRegistry(hand, samplingOf);
  const current = (): AdapterRegistry => {
    const entries = templates.adapters();
    const names = templates.sampling();
    if (entries !== seen || names !== seenNames) {
      seen = entries;
      seenNames = names;
      registry = makeAdapterRegistry(
        [...hand, ...entries.filter((adapter) => !taken.has(adapter.manifest.id))],
        (engine) => (engine === TEMPLATE_ENGINE ? names : undefined),
      );
    }
    return registry;
  };
  return { get: (model) => current().get(model), list: () => current().list() };
};

/**
 * Checks every adapter's engine kind against the engines of this studio, so a manifest that
 * names an engine nobody built fails the start, not the first job.
 * @throws {AppError} `INTERNAL` naming the adapter and the engine kind.
 */
export const checkAdapterEngines = (adapters: AdapterRegistry, engines: EngineRegistry): void => {
  for (const { manifest } of adapters.list()) {
    // a remote model is joined to every studio that builds its registry itself, while an engine setup a test brings may lack fal's
    // (a request naming it is then refused at the submit); the real setup always has it
    if (manifest.remote === undefined && engines.get(manifest.engine) === undefined) {
      throw new AppError(
        'INTERNAL',
        `The adapter ${manifest.id} needs the engine "${manifest.engine}", which this studio does not have`,
        { details: { model: manifest.id, engine: manifest.engine } },
      );
    }
  }
};
