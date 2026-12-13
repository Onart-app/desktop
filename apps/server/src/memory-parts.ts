/**
 * The parts the memory service is given: a model's parts from its smallest
 * graph (`makeModelParts`), a post-processing procedure's parts on the engine of the chosen model, and the LLM while the
 * studio's server has a model. Also the live switches and idle minutes and the LLM as a residency.
 */
import {
  AppError,
  JobIdSchema,
  loadTypeOf,
  placeIn,
  HELD_POSTPROCESS_KINDS as POST_KINDS,
  HELPER_KINDS_WITHOUT_DEFAULT,
  PROCEDURE_LOAD_TYPE,
  heldKindOf,
  restsOnCpu,
  roleVariant,
  TEXT_ENCODER_ROLE,
  variantFileName,
} from '@onart/contracts';
import { kindOfTarget, makeModelParts, procedureAdapter } from '@onart/core';
import { randomIds, randomSeeds } from '@onart/infra';

import {
  companionMarkOf,
  heldHelperOf,
  MIB,
  probedParts,
  procedureFactsOf,
} from './memory-procedure-parts.ts';
import { memorySettingsOf } from './settings-memory.ts';
import { encoderMayRunOnCpu, encoderOnCpuOf } from './submit-support.ts';

import type { EnginePostJob } from './memory-procedure-parts.ts';
import type { MemoryBridge } from './memory-bridge.ts';
import type { WorkSide } from './work-side.ts';
import type { EngineSetup } from './engines.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type { SettingsStore } from './settings.ts';

import type {
  AdapterRegistry,
  ChosenPart,
  EventBus,
  LlmResidency,
  MemoryConfig,
  EnginePart,
  ModelParts,
} from '@onart/core';
import type {
  LlmServerStatus,
  Manifest,
  MemoryPartKey,
  ModelId,
  EnginePostProcessKind,
  HelperKind,
  PostProcessHelper,
} from '@onart/contracts';

/** What the part builders read. */
export interface PartBuilderDeps {
  bridge: MemoryBridge;
  adapters: AdapterRegistry;
  setup: EngineSetup;
  settings: SettingsStore;
  llm: WiredLlm;
  modelParts: ModelParts;
  /** The same parts as the video card computes them (`modelPartsOnGpuOf`). */
  modelPartsOnGpu: ModelParts;
  /** The variant chosen per role for a model (`models.variants` over the fit pick): its file gives the part's size. */
  chosenVariants: (model: ModelId) => Readonly<Record<string, string>>;
  /** What the LLM's last start measured (`llmMeasuresOf`). */
  measures: LlmMeasures;
  /** The restorer the last press chose, when the settings pick none (a restorer has no default to stand in): its part is tabled so the job can load it. */
  restorer: () => ChosenRestorer | undefined;
  /** The model a procedure of a helper kind would run now, as the catalog names it (see {@link RunningHelper}). */
  running: (kind: HelperKind) => RunningHelper | undefined;
}

/**
 * The model a procedure of a helper kind would run now: its catalog name, and the helper a job would carry when a row holds it (the
 * user's pick, or the studio's own model of the kind while it is installed); with no such row the kind's default graph runs, which
 * names no helper.
 */
export interface RunningHelper {
  readonly name: string;
  readonly chosen?: ChosenRestorer;
  /** The kind's default file with its size, as the catalog's row of it says: what a graph that names no helper loads. */
  readonly defaultFile?: { readonly file: string; readonly bytes: number };
  /**
   * The kind's default graph is no model a press runs, because the catalog crowns another one: with no pick and the crown not installed
   * an engine that loads weights refuses the press, so no run would load a part and none is drawn as chosen.
   */
  readonly noDefault?: true;
}

/** The restorer a press chose: its file and runner, and its size when known (the part's size reads the estimate without it). */
export interface ChosenRestorer {
  readonly helper: Pick<PostProcessHelper, 'file' | 'runner' | 'companions'> &
    Partial<Pick<PostProcessHelper, 'name'>>;
  readonly bytes?: number;
  /** Every file of a model of several files with its size (the primary's too); absent: the one file, `bytes` long. */
  readonly files?: readonly { readonly file: string; readonly bytes: number }[];
}

/** The chosen parts a model, a procedure or the LLM contributes (see the module comment). */
export interface PartBuilders {
  /** The parts of one model; a model's engine that does not use the GPU keeps them in RAM. */
  chosenOf(model: ModelId): ChosenPart[];
  /** The LLM as a part, while the studio's own server has a model (`source` studio). */
  llmChosen(): ChosenPart[];
  /**
   * Notes the parts of one model and its procedures' on its engine, from the model's plan: a submit of that model calls it,
   * so a default-held part is held when the reading is taken. A model whose plan cannot be read is left alone (its submit says why).
   */
  noteModel(model: ModelId): void;
  /** The model a part was noted or chosen for (a held part the chosen set does not name still has its model). */
  modelOfKey(key: MemoryPartKey): ModelId | undefined;
  /** The name a part was last described by (a helper by its catalog name): a held part no choice names now keeps it, never its loader's class. */
  nameOfKey(key: MemoryPartKey): string | undefined;
  /**
   * A procedure's parts (`upscale-2048` and `upscale` share one, `cutout`) over the helper model the settings pick, named on the
   * engine of `model`; with no model chosen, on the engine of the first model the studio knows (a procedure is always in the chosen
   * set). Empty when the studio has no model at all. With `helper` (the one a job carries, fixed at its submit) the parts are that
   * helper's, whatever the settings pick.
   */
  postProcessParts(
    kind: EnginePostProcessKind,
    model: ModelId | undefined,
    helper?: ChosenRestorer,
  ): ChosenPart[];
}

/** What the LLM's last start measured, per installed id: its VRAM delta (`deltaMb`) and the file-memory estimate (`needMb`). */
export interface LlmMeasure {
  readonly deltaMb: number | null;
  readonly needMb: number | null;
}

/** The LLM's measures, read through the runtime (async) and handed out synchronously (the residency and the chosen part need it). */
export interface LlmMeasures {
  /** The measure of the installed `id` as known now; a read starts a refresh when the cache holds another id. */
  of(id: string): LlmMeasure | undefined;
  /** Reads the measure of `id` again (after a start, so the new delta is the one in force). */
  remeasure(id: string): Promise<void>;
}

/** The LLM's measures over the runtime and the catalog (see `LlmMeasures`). */
export const llmMeasuresOf = (llm: WiredLlm): LlmMeasures => {
  let known: (LlmMeasure & { readonly id: string }) | undefined;
  const remeasure = async (id: string): Promise<void> => {
    const [record, resolved] = await Promise.all([
      llm.runtime.lastLoad(id),
      llm.catalog.resolve(id),
    ]);
    known = {
      id,
      deltaMb: record?.deltaMb ?? null,
      needMb: resolved?.installed.needMb ?? null,
    };
  };
  return {
    of: (id) => {
      if (known?.id !== id) {
        remeasure(id).catch(() => undefined);
      }
      return known?.id === id ? known : undefined;
    },
    remeasure,
  };
};

/**
 * A part's size from its manifest files: the part's `file` names every file its loader reads (the engine joins several
 * with «, »); each is matched against the chosen variant of every source role, by its name with or without the role's collision
 * folder, and the bytes of what matches add up, in MiB. No role name is read: a checkpoint's `checkpoint`, a `diffusion2` and two
 * encoder loaders each get their own file. Undefined when nothing matches (the stub, a procedure's loader, a file the manifest
 * does not source), which keeps the estimate.
 */
const fileSizeOf = (
  manifest: Manifest,
  partFile: string | undefined,
  chosen: Readonly<Record<string, string>>,
): number | undefined => {
  if (partFile === undefined) return undefined;
  const sourced = Object.entries(manifest.sources ?? {}).map(([role, source]) => {
    const variant = roleVariant(manifest, role, chosen[role]);
    // a file of his own is named with a backslash between its sub-folders; the part's file list uses a slash
    const name = variantFileName(variant).replaceAll('\\', '/');
    return {
      bytes: variant.bytes,
      names: [name, [...source.folder.split('/').slice(1), name].join('/')],
    };
  });
  let bytes = 0;
  let matched = false;
  for (const wanted of partFile.split(', ')) {
    const hit = sourced.find((role) => role.names.includes(wanted.replaceAll('\\', '/')));
    if (hit !== undefined) {
      bytes += hit.bytes;
      matched = true;
    }
  }
  return matched ? Math.ceil(bytes / MIB) : undefined;
};

/** What reading a model's parts takes, whatever the placement. */
const partsDepsOf = (side: Pick<WorkSide, 'adapters' | 'setup' | 'chosenVariants'>) => ({
  adapters: side.adapters,
  engines: side.setup.registry,
  ids: randomIds,
  seeds: randomSeeds,
  chosenVariants: side.chosenVariants,
});

/** A model's parts from its smallest graph, read with the variants and the placement a job gets (`makeModelParts`). */
export const modelPartsOf = (
  side: Pick<WorkSide, 'adapters' | 'setup' | 'chosenVariants' | 'placement'>,
): ModelParts => makeModelParts({ ...partsDepsOf(side), placement: side.placement });

/** The same parts with no placement: the graph as the video card computes it, so each has the key it has there. */
export const modelPartsOnGpuOf = (
  side: Pick<WorkSide, 'adapters' | 'setup' | 'chosenVariants'>,
): ModelParts => makeModelParts(partsDepsOf(side));

/** The part's name in the window: the diffusion model's label, else the file (or the loader's class). */
const nameOf = (label: string, part: EnginePart): string =>
  part.role === 'diffusion' ? label : (part.file ?? part.class);

/** The live «Автоматично завантажувати» switches and idle minutes, and their change news. */
export const memoryConfigOf = (settings: SettingsStore, bus: EventBus): MemoryConfig => ({
  autoLoad: () => memorySettingsOf(settings.config()).autoLoad,
  where: (key, loadType) => placeIn(memorySettingsOf(settings.config()), key, loadType),
  idleMinutes: () => {
    const { idleToRamMinutes, idleOutMinutes } = memorySettingsOf(settings.config());
    return { toRam: idleToRamMinutes, out: idleOutMinutes };
  },
  caps: () => {
    const { ramCapMb, vramCapMb } = memorySettingsOf(settings.config());
    return { ramMb: ramCapMb, vramMb: vramCapMb };
  },
  onChange: (listener) =>
    bus.subscribe((event) => {
      if (event.type === 'settings.changed') listener();
    }),
});

/**
 * The LLM server as a residency: read from its status, loaded and unloaded by the service's lane. Its VRAM is the
 * measured delta of its last start (or the file-memory estimate) while the server is ready on the GPU, so a loaded LLM
 * reads «VRAM» and the room sees it; a CPU model holds no VRAM.
 */
export const llmResidency = (llm: WiredLlm, measures: LlmMeasures): LlmResidency => ({
  read: () => {
    const status = llm.runtime.status();
    if (status.state === 'no-model') return null;
    const measure = status.model === undefined ? undefined : measures.of(status.model);
    const cause = llm.runtime.cause();
    const freeBefore = llm.runtime.startFreeMb();
    return {
      // a server that names no model (stopped) leaves the part the name the settings chose
      name: status.model ?? null,
      state: status.state,
      external: status.source === 'external',
      vramMb: llmVramOf(status, measure),
      ...(freeBefore === undefined ? {} : { freeBeforeMb: freeBefore }),
      stale: status.stale ?? false,
      parked: llm.runtime.parked(),
      ...(status.reason === undefined ? {} : { reason: status.reason }),
      ...(cause === undefined ? {} : { cause }),
    };
  },
  load: async (signal, options) => {
    if (signal.aborted) {
      throw new AppError('CANCELLED', 'The helper start was cancelled');
    }
    const cancel = (): void => {
      void llm.runtime.cancelLoad();
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const { author = 'user', ...loadOptions } = options ?? {};
      await llm.runtime.load(author, loadOptions);
    } finally {
      signal.removeEventListener('abort', cancel);
    }
    const id = llm.runtime.status().model;
    if (id !== undefined) {
      await measures.remeasure(id).catch(() => undefined);
    }
  },
  unload: () => llm.runtime.unload(),
  park: () => llm.runtime.park(),
});

/** What the builders share: the deps, the «Автоматично» switch of a part's role, and which model each part was noted for. */
interface BuilderState {
  readonly deps: PartBuilderDeps;
  readonly autoOf: (role: EnginePart['role']) => boolean;
  readonly modelOf: Map<MemoryPartKey, ModelId>;
  readonly nameOf: Map<MemoryPartKey, string>;
}

/** Remembers each part's name by its key and returns the parts, so a later reading of the engine can name what no choice names. */
const described = (state: BuilderState, parts: ChosenPart[]): ChosenPart[] => {
  for (const part of parts) state.nameOf.set(part.spec.key, part.name);
  return parts;
};

/** The LLM's size and where it came from: its measured VRAM delta, else the file-memory estimate. */
const llmSizeOf = (measure: LlmMeasure | undefined): Pick<ChosenPart, 'sizeMb' | 'sizeFrom'> => {
  const delta = measure?.deltaMb;
  return typeof delta === 'number'
    ? { sizeMb: delta, sizeFrom: 'memory' }
    : { sizeMb: measure?.needMb ?? null, sizeFrom: 'estimate' };
};

/** The VRAM an LLM holds now: its measure while the studio's own server is ready on the GPU; none otherwise. */
const llmVramOf = (status: LlmServerStatus, measure: LlmMeasure | undefined): number | null => {
  const onGpu = status.source === 'studio' && status.device !== 'cpu' && status.state === 'ready';
  if (!onGpu) return null;
  return measure?.deltaMb ?? measure?.needMb ?? null;
};

/** The LLM as a part, while the studio's own server has a model (`source` studio). */
const llmPartOf = ({ llm, measures, settings }: PartBuilderDeps): ChosenPart[] => {
  const status = llm.runtime.status();
  if (status.source !== 'studio' || status.state === 'no-model') return [];
  // A stopped server names no model: the one the settings pick is the one a load starts, so its size is the room to judge.
  const picked = settings.config().llm.local.active;
  const model = status.model ?? (picked === '' ? undefined : picked);
  const measure = model === undefined ? undefined : measures.of(model);
  return [
    {
      spec: {
        key: 'llm',
        role: 'llm',
        class: 'llm',
        ...(model === undefined ? {} : { file: model }),
      },
      name: model ?? 'LLM',
      models: [],
      // where it runs is the placement's alone (`ram` = CPU), read from its VRAM
      device: 'gpu',
      ...llmSizeOf(measure),
      auto: memorySettingsOf(settings.config()).autoLoad.llm,
    },
  ];
};

/** A text encoder's facts about the processor: whether its variant may compute there and, if so, the key it has on the video card. */
const processorFactsOf = (
  deps: PartBuilderDeps,
  model: ModelId,
  spec: EnginePart,
  { cpuAllowed, onCpu }: { cpuAllowed: boolean; onCpu: boolean },
): Pick<ChosenPart, 'cpuAllowed' | 'gpuKey'> => {
  if (spec.role !== TEXT_ENCODER_ROLE) {
    return {};
  }
  if (!cpuAllowed) {
    return { cpuAllowed };
  }
  const onGpu = onCpu
    ? deps.modelPartsOnGpu(model).find((part) => part.role === spec.role && part.file === spec.file)
    : spec;
  return { cpuAllowed, gpuKey: onGpu?.key ?? spec.key };
};

/** The parts of one model, sized from its manifest files and placed by its engine and encoder setting. */
const chosenPartsOf = (state: BuilderState, model: ModelId): ChosenPart[] => {
  const { deps } = state;
  const adapter = deps.adapters.get(model);
  if (adapter === undefined) {
    throw new AppError('NOT_FOUND', `No model ${model}`, { details: { model } });
  }
  const parts = deps.bridge.noteParts(adapter.manifest.engine, deps.modelParts(model));
  for (const spec of parts) state.modelOf.set(spec.key, model);
  // A part lives in RAM only when its engine does not use the GPU (the stub) or it is a text encoder set to the CPU.
  const onGpuEngine = deps.setup.registry.get(adapter.manifest.engine)?.usesGpu !== false;
  const variants = deps.chosenVariants(model);
  const cpuEncoder = encoderOnCpuOf(
    adapter.manifest,
    variants[TEXT_ENCODER_ROLE],
    deps.settings.config(),
  );
  const cpuAllowed = encoderMayRunOnCpu(adapter.manifest, variants[TEXT_ENCODER_ROLE]);
  return described(
    state,
    parts.map((spec) => {
      const fileMb = fileSizeOf(adapter.manifest, spec.file, variants);
      const onCpu = !onGpuEngine || (spec.role === TEXT_ENCODER_ROLE && cpuEncoder);
      return {
        spec,
        name: nameOf(adapter.manifest.label, spec),
        models: [model],
        device: onCpu ? 'cpu' : 'gpu',
        ...processorFactsOf(deps, model, spec, { cpuAllowed, onCpu }),
        sizeMb: fileMb ?? null,
        sizeFrom: fileMb === undefined ? 'estimate' : 'file',
        auto: state.autoOf(spec.role),
      };
    }),
  );
};

/**
 * Whether a press over `pick` runs nothing: an engine that loads weights refuses a press over no model when the kind's default is no model
 * it runs, so no run loads a part and none is drawn as chosen.
 */
const pressRunsNothing = (
  entry: { readonly usesGpu: boolean } | undefined,
  pick: ChosenRestorer | undefined,
  running: RunningHelper | undefined,
): boolean => pick === undefined && entry?.usesGpu === true && running?.noDefault === true;

/**
 * A procedure's parts (`upscale-2048` and `upscale` share one, `cutout`, `restore`), named on the engine of `model` over the helper model the
 * settings pick; with no model chosen, on the engine of the first model the studio knows (a procedure is always in the chosen set).
 * Empty when the studio has no model at all. A job's own `helper` (fixed on it at submit) stands in for the pick.
 */
const procedurePartsOf = (
  state: BuilderState,
  kind: EnginePostProcessKind,
  model: ModelId | undefined,
  helper?: ChosenRestorer,
): ChosenPart[] => {
  const { deps } = state;
  const adapter = procedureAdapter(deps.adapters, model);
  if (adapter === undefined) return [];
  const held = heldKindOf(kind);
  const pick = helper ?? heldHelperOf(deps, held);
  const entry = deps.setup.registry.get(adapter.manifest.engine);
  const heldKind = kindOfTarget(held);
  const running = heldKind === undefined ? undefined : deps.running(heldKind);
  if (pressRunsNothing(entry, pick, running)) return [];
  const job: EnginePostJob = {
    jobId: JobIdSchema.parse('job_0000000000'),
    kind: held,
    input: { name: `${'0'.repeat(64)}.png`, sha256: '0'.repeat(64), source: '' },
    source: { width: 1024, height: 1024 },
    target: { width: 2048, height: 2048 },
    ...(pick === undefined
      ? {}
      : {
          helper: {
            ...pick.helper,
            name: pick.helper.name ?? pick.helper.file,
            sha256: '0'.repeat(64),
          },
        }),
  };
  // a kind with no default has no part until a helper is picked or pressed: the engine may name none
  const withoutDefault = heldKind !== undefined && HELPER_KINDS_WITHOUT_DEFAULT.includes(heldKind);
  const parts = deps.bridge.noteParts(
    adapter.manifest.engine,
    probedParts(entry, job, withoutDefault && pick === undefined),
  );
  const factsOf = procedureFactsOf({ pick, carried: helper, running, parts });
  const markOf = companionMarkOf(pick, parts);
  // a part rests on the processor when its loader's row says so (it has no patcher a hold could place) or its engine runs off the GPU
  return described(
    state,
    parts.map((spec) => ({
      spec,
      models: [],
      device: entry?.usesGpu === false || restsOnCpu(spec.class) ? 'cpu' : 'gpu',
      ...factsOf(spec),
      ...markOf(spec),
      // the parts a procedure names follow the aux «Автоматично», whatever their loader's role: the one fact every reader of the switch reads
      loadType: PROCEDURE_LOAD_TYPE,
      auto: memorySettingsOf(deps.settings.config()).autoLoad[PROCEDURE_LOAD_TYPE],
    })),
  );
};

/** Notes one model's parts and its procedures' on its engine (see `PartBuilders.noteModel`). */
const noteModelOf = (state: BuilderState, model: ModelId): void => {
  const adapter = state.deps.adapters.get(model);
  if (adapter !== undefined) {
    for (const spec of state.deps.bridge.noteParts(
      adapter.manifest.engine,
      state.deps.modelParts(model),
    )) {
      state.modelOf.set(spec.key, model);
    }
  }
  for (const kind of POST_KINDS) procedurePartsOf(state, kind, model);
};

/** Builds the chosen parts of models, procedures and the LLM (see `PartBuilders`). */
export const makePartBuilders = (deps: PartBuilderDeps): PartBuilders => {
  const autoOf = (role: EnginePart['role']): boolean =>
    memorySettingsOf(deps.settings.config()).autoLoad[loadTypeOf(role)];
  const state: BuilderState = { deps, autoOf, modelOf: new Map(), nameOf: new Map() };
  return {
    chosenOf: (model) => chosenPartsOf(state, model),
    llmChosen: () => llmPartOf(deps),
    noteModel: (model) => {
      try {
        noteModelOf(state, model);
      } catch {
        // A model with no plain mode has no parts to note (its submit says so).
      }
    },
    modelOfKey: (key) => state.modelOf.get(key),
    nameOfKey: (key) => state.nameOf.get(key),
    postProcessParts: (kind, model, helper) => procedurePartsOf(state, kind, model, helper),
  };
};
