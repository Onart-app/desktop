import { catalogFacets, catalogPage, detailOf, emptyCatalog } from './diffusion-catalog.ts';

import type { DiffusionCatalogState } from './diffusion-catalog.ts';
import type {
  DiffusionCatalogInput,
  DiffusionDetail,
  DiffusionFacetsInput,
  ModelParams,
  ModelParamsPatch,
  ModelTargetFiles,
  Settings,
  SettingsSetInput,
} from '@onart/contracts';

/** The double's side of the «Моделі зображень» catalog: the state the test sets and what the SPA asked. */
export interface DiffusionControls {
  /** What the catalog answers from; the rows' presence and sizes follow the file listing (`ModelsStudio.targets`). */
  catalog: DiffusionCatalogState;
  /** The input of every `models.catalog` call, in order. */
  catalogCalls: DiffusionCatalogInput[];
  /** The input of every `models.catalogFacets` call, in order. */
  facetCalls: DiffusionFacetsInput[];
  /** The id of every `models.detail` call, in order. */
  detailCalls: string[];
  /** The input of every `models.files` call, in order (`undefined` for the bare call). */
  fileInputs: ({ models?: string[] } | undefined)[];
  /** Makes `models.catalog` fail as a call (the studio does not answer) until `false`. */
  failCatalog: (fail: boolean) => void;
  /** Holds `models.catalog` unanswered; the returned function lets it answer. */
  holdCatalog: () => () => void;
}

/** The controls' initial value and the state the procedures share. */
export interface DiffusionInner {
  failing: boolean;
  gate: Promise<void>;
}

/** The double's controls with their initial values, and the state its procedures share. */
export const newControls = (): { controls: DiffusionControls; inner: DiffusionInner } => {
  const inner: DiffusionInner = { failing: false, gate: Promise.resolve() };
  return {
    inner,
    controls: {
      catalog: emptyCatalog(),
      catalogCalls: [],
      facetCalls: [],
      detailCalls: [],
      fileInputs: [],
      failCatalog: (fail) => {
        inner.failing = fail;
      },
      holdCatalog: () => {
        let release = (): void => undefined;
        inner.gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        return release;
      },
    },
  };
};

/** One profile's departures. */
interface ProfileValues {
  steps?: number | undefined;
  longSide?: number | undefined;
}

/** `record` without its undefined values. */
const compact = <T extends object>(record: T): T =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as T;

/** A value after a patch: `undefined` leaves it, `null` or the recommended value removes it, else it is the new departure. */
function departed<T>(
  current: T | undefined,
  patch: T | null | undefined,
  recommended: T | undefined,
): T | undefined {
  if (patch === undefined) {
    return current;
  }
  return patch === null || patch === recommended ? undefined : patch;
}

/** One profile after a patch; undefined when nothing of it departs from the recommendation. */
function departProfile(
  current: ProfileValues | undefined,
  patch: { steps?: number | null | undefined; longSide?: number | null | undefined } | null,
  recommended: ProfileValues | undefined,
): ProfileValues | undefined {
  if (patch === null) {
    return undefined;
  }
  const kept = compact({
    steps: departed(current?.steps, patch.steps, recommended?.steps),
    longSide: departed(current?.longSide, patch.longSide, recommended?.longSide),
  });
  return Object.keys(kept).length === 0 ? undefined : kept;
}

/** The departures from a model's recommended values after `patch`: the studio keeps only departures. */
function depart(
  current: ModelParams,
  patch: ModelParamsPatch,
  recommended: ModelParams,
): ModelParams {
  const names = new Set([
    ...Object.keys(current.profiles ?? {}),
    ...Object.keys(patch.profiles ?? {}),
  ]);
  const profiles = compact<Record<string, ProfileValues | undefined>>(
    Object.fromEntries(
      [...names].map((name) => {
        const asked = patch.profiles?.[name];
        return [
          name,
          departProfile(
            current.profiles?.[name],
            asked === undefined ? {} : asked,
            recommended.profiles?.[name],
          ),
        ];
      }),
    ),
  );
  return compact({
    cfg: departed(current.cfg, patch.cfg, recommended.cfg),
    sampler: departed(current.sampler, patch.sampler, recommended.sampler),
    scheduler: departed(current.scheduler, patch.scheduler, recommended.scheduler),
    profiles:
      Object.keys(profiles).length === 0 ? undefined : (profiles as Record<string, ProfileValues>),
  });
}

/** The settings after a `models.params` patch, as the studio merges it: per model and field, only departures stay; a model left with none goes. */
export function applyParams(
  catalog: DiffusionCatalogState,
  settings: Settings,
  input: SettingsSetInput,
): Settings {
  const patch = input.models?.params;
  if (patch === undefined) {
    return settings;
  }
  const params: Record<string, ModelParams> = { ...settings.models.params };
  for (const [model, change] of Object.entries(patch)) {
    const next =
      change === null ? {} : depart(params[model] ?? {}, change, catalog.recommended[model] ?? {});
    if (Object.keys(next).length === 0) {
      Reflect.deleteProperty(params, model);
    } else {
      params[model] = next;
    }
  }
  return { ...settings, models: { ...settings.models, params } };
}

/** What the studio answers to `models.files`: with `models`, those models whatever their state; bare, the hand models, the post-processing and the catalog models with a file on disk or queued. */
export function filesAnswer(
  targets: readonly ModelTargetFiles[],
  hand: readonly string[],
  input: { models?: string[] } | undefined,
): ModelTargetFiles[] {
  const named = input?.models;
  if (named !== undefined) {
    return targets.filter((one) => named.includes(one.id));
  }
  return targets.filter(
    (one) =>
      one.kind === 'postprocess' ||
      hand.includes(one.id) ||
      one.files.some((file) => file.status.state !== 'missing' || file.download !== undefined),
  );
}

/** The grafted procedures `models.catalog | catalogFacets | detail`, over the studio's file listing (`listing`: with each variant's `chosen` flag following the settings) and settings. */
export function catalogProcedures(
  studio: {
    settings: Settings;
  } & DiffusionControls,
  listing: () => ModelTargetFiles[],
  inner: DiffusionInner,
) {
  const overridesOf = (id: string): ModelParams => studio.settings.models.params?.[id] ?? {};
  return {
    catalog: (input: DiffusionCatalogInput) => {
      studio.catalogCalls.push(structuredClone(input));
      return inner.gate.then(() =>
        inner.failing
          ? Promise.reject(new Error('studio unreachable'))
          : structuredClone(catalogPage(studio.catalog, listing(), input)),
      );
    },
    catalogFacets: (input: DiffusionFacetsInput) => {
      studio.facetCalls.push(structuredClone(input));
      return Promise.resolve(structuredClone(catalogFacets(studio.catalog, listing(), input)));
    },
    detail: (input: { id: string }): Promise<DiffusionDetail> => {
      studio.detailCalls.push(input.id);
      const detail = detailOf(studio.catalog, listing(), input.id, overridesOf(input.id));
      return detail === undefined
        ? Promise.reject(Object.assign(new Error('not found'), { code: 'NOT_FOUND' }))
        : Promise.resolve(structuredClone(detail));
    },
  };
}
