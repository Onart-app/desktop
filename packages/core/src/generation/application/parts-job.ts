import {
  AppError,
  ImageRefSchema,
  isLocalPostProcess,
  modeInputs,
  PROCEDURE_LOAD_TYPE,
  resolveModelFiles,
  textModeOf,
} from '@onart/contracts';

import { describeMode } from '../domain/model-info.ts';
import { resolveRequest } from '../domain/resolve-request.ts';
import { isRemoteAdapter, procedureAdapter } from './adapter-registry.ts';
import { postJobOf } from './post-job.ts';

import type { EnginePart } from '../../memory/index.ts';
import type { EngineRegistry } from '../../engines/index.ts';
import type { IdGen } from '../../system/index.ts';
import type { AdapterRegistry, SeedSource } from './ports.ts';
import type { PostProcessWork } from '@onart/contracts';
import type {
  GenerationRequest,
  Manifest,
  ModelId,
  ResolvedImage,
  ResolvedJob,
  RunPlacement,
} from '@onart/contracts';

/** What the parts of a graph are read with: the adapters and engines, the variants and the placement a job gets. */
export interface PartsJobDeps {
  adapters: AdapterRegistry;
  engines: EngineRegistry;
  /** Draws the job id of a model's smallest graph (it has no row; the id only names the engine's files). */
  ids: IdGen;
  /** Draws the seed of that graph; its value does not matter, only its graph does. */
  seeds: SeedSource;
  /** The variant chosen per role for a model, as `generate.submit` reads it; without it the defaults. */
  chosenVariants?: ((model: ModelId) => Readonly<Record<string, string>>) | undefined;
  /** Where the movable parts run, as a job's run reads it; without it the adapter's default placement. */
  placement?: ((job: ResolvedJob) => RunPlacement) | undefined;
}

/** The parts a job's graph loads, as the memory keys them. */
export type JobParts = (
  resolved: ResolvedJob,
  postprocess?: PostProcessWork,
) => readonly EnginePart[];

/** The files the engine's own loaders of a job's graph read inside the job (`Engine.ownFiles`), for the submit's word. */
export type JobOwnFiles = (resolved: ResolvedJob) => readonly string[];

/** The model's parts for a load, from its smallest graph (`memory.load({ model })`). */
export type ModelParts = (model: ModelId) => readonly EnginePart[];

/** The side of a model's picture when its manifest declares no limits. */
const FALLBACK_SIDE = 256;

/** A non-empty prompt: the models refuse an empty one, and the text does not matter for a graph that is not run. */
const PARTS_PROMPT = 'warm-up';

/** Ids no row carries: `resolveRequest` only reads the request's parameters, never the project or thread. */
const NO_PROJECT = 'prj_0000000000';
const NO_THREAD = 'thr_0000000000';

/** Where a placeholder input image would be; nothing opens it. */
const PLACEHOLDER_PATH = 'E:\\parts\\input.png';

/** The mode a model's parts are read in: its text mode (`textModeOf`, found by what it takes), else its first mode. */
const partsMode = (manifest: Manifest): string => {
  const described = Object.entries(manifest.modes).map(([name, mode]) =>
    describeMode(manifest, name, mode),
  );
  return (textModeOf(described) ?? described[0])?.name ?? '';
};

/** An input image no one reads: only the loaders of the built graph matter, so a placeholder of the right size stands for it. */
const placeholderImage = (ref: string, side: number): ResolvedImage => ({
  ref: ImageRefSchema.parse(ref),
  sha256: '0'.repeat(64),
  path: PLACEHOLDER_PATH,
  width: side,
  height: side,
});

/** The input images a mode needs, as placeholders: its fewest refs, an init and a mask when it takes them, and the fewest of each named input. */
const placeholderImages = (manifest: Manifest, mode: string, side: number) => {
  const inputs = modeInputs(manifest.modes[mode] ?? {});
  return {
    refs: Array.from({ length: inputs.refs.min }, (_, index) =>
      placeholderImage(`frm_00000001${String(index).padStart(2, '0')}`, side),
    ),
    ...(inputs.init ? { init: placeholderImage('ast_0000000200', side) } : {}),
    ...(inputs.mask ? { mask: placeholderImage('ast_0000000300', side) } : {}),
    named: Object.fromEntries(
      Object.entries(inputs.images).map(([name, { min }], at) => [
        name,
        Array.from({ length: min }, (_, index) =>
          placeholderImage(`frm_00000004${String(at * 10 + index).padStart(2, '0')}`, side),
        ),
      ]),
    ),
  };
};

/** The side of a model's smallest picture. */
const sideOf = (manifest: Manifest): number => manifest.limits?.minSide ?? FALLBACK_SIDE;

/** The smallest request of a model: its mode at its smallest size and fewest steps. */
const smallestRequest = (manifest: Manifest, mode: string): GenerationRequest => {
  const side = sideOf(manifest);
  return {
    projectId: NO_PROJECT,
    threadId: NO_THREAD,
    model: manifest.id,
    mode,
    prompt: PARTS_PROMPT,
    aspect: { width: side, height: side },
    advanced: { steps: Math.max(1, manifest.advanced?.steps?.[0] ?? 1) },
  };
};

/** A job's graph as its engine would run it, with that engine; none for a pixel step or a model without an engine. */
const graphOf = (
  deps: Pick<PartsJobDeps, 'adapters' | 'engines' | 'placement'>,
  resolved: ResolvedJob,
  postprocess?: PostProcessWork,
) => {
  if (postprocess !== undefined && isLocalPostProcess(postprocess.kind)) {
    return undefined; // a pixel step loads nothing
  }
  const adapter =
    postprocess === undefined
      ? deps.adapters.get(resolved.model)
      : procedureAdapter(deps.adapters, resolved.model);
  const entry = adapter && deps.engines.get(adapter.manifest.engine);
  if (adapter === undefined || entry === undefined || isRemoteAdapter(adapter)) {
    return undefined; // a remote model has no parts: nothing of it is ever loaded here
  }
  const job =
    postprocess === undefined
      ? adapter.buildJob(resolved, deps.placement?.(resolved))
      : postJobOf(resolved.jobId, resolved, postprocess);
  return { engine: entry.engine, job };
};

/**
 * The parts of a job: its graph is built the way a run builds it, and the engine names the parts it would
 * load. Nothing runs. A post-processing job names its upscaler or cut-out part, each following the helper switch
 * (`PROCEDURE_LOAD_TYPE`); a generation names its diffusion, encoders and VAE, as its variants and placement settle them,
 * each following its role's switch.
 */
export const makeJobParts =
  (deps: PartsJobDeps): JobParts =>
  (resolved, postprocess) => {
    const graph = graphOf(deps, resolved, postprocess);
    const parts = graph?.engine.parts?.(graph.job) ?? [];
    return postprocess === undefined
      ? parts
      : parts.map((part) => ({ ...part, loadType: PROCEDURE_LOAD_TYPE }));
  };

/**
 * The files the engine's own loaders of a generation job read inside the job: its graph is built as a run builds
 * it and the engine names the files of the loaders it cannot hold ahead. None for a post-processing job or an engine without any.
 */
export const makeJobOwnFiles =
  (deps: Pick<PartsJobDeps, 'adapters' | 'engines' | 'placement'>): JobOwnFiles =>
  (resolved) => {
    const graph = graphOf(deps, resolved);
    return graph !== undefined && 'payload' in graph.job
      ? (graph.engine.ownFiles?.(graph.job) ?? [])
      : [];
  };

/**
 * The parts of a model (`memory.load({ model })`, `onart load <model>`): the smallest graph of its first mode that needs no image (else its first mode, with placeholder images), built with the
 * variants a job would get, read for its parts. @throws {AppError} `NOT_FOUND` for an unknown model, `INTERNAL` when its
 * engine is not set up, `UNSUPPORTED_BY_MODEL` for a model whose graph cannot be built.
 */
export const makeModelParts =
  (deps: PartsJobDeps): ModelParts =>
  (model) => {
    const adapter = deps.adapters.get(model);
    if (adapter === undefined) {
      throw new AppError('NOT_FOUND', `No model ${model}`, { details: { model } });
    }
    const { manifest } = adapter;
    if (isRemoteAdapter(adapter)) {
      return [];
    }
    const entry = deps.engines.get(manifest.engine);
    if (entry === undefined) {
      throw new AppError('INTERNAL', `${manifest.label} needs an engine that is not set up`, {
        details: { model },
      });
    }
    const files = resolveModelFiles(manifest, deps.chosenVariants?.(model) ?? {});
    const mode = partsMode(manifest);
    try {
      const resolution = resolveRequest({
        request: smallestRequest(manifest, mode),
        manifest,
        adapterVersion: `${manifest.version}+${entry.lock}`,
        images: placeholderImages(manifest, mode, sideOf(manifest)),
        loras: [],
        files,
      });
      const resolved = resolution.job(deps.seeds.next(), deps.ids.next('job'));
      return entry.engine.parts?.(adapter.buildJob(resolved, deps.placement?.(resolved))) ?? [];
    } catch (error) {
      throw new AppError(
        'UNSUPPORTED_BY_MODEL',
        `${manifest.label} has no graph its parts can be read from`,
        { details: { model }, cause: error },
      );
    }
  };
