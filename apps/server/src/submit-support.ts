import { roleVariant, TEXT_ENCODER_ROLE } from '@onart/contracts';
import { makeModelFiles, POSTPROCESS_MODELS } from '@onart/infra';

import { chosenVariantsOf } from './chosen-variants.ts';
import { withHelperPicks } from './helper-picks.ts';
import { makeMissingFiles } from './missing-files.ts';
import {
  cachedPresence,
  keepWholeVariantsFresh,
  makePresence,
  makeWholeVariants,
} from './model-presence.ts';
import { catalogRoots, modelRootsKey } from './model-roots.ts';
import { helpersSettingsOf } from './settings-helpers.ts';

import type { StudioConfig } from './config.ts';
import type { RouterContext } from './router-context.ts';
import type { SettingsStore } from './settings.ts';
import type { WireContext } from './wire.ts';
import type { Frame, Manifest, ModelId, ResolvedJob, RunPlacement } from '@onart/contracts';
import type { AdapterRegistry, EventBus, FilePresence, ModelFiles } from '@onart/core';
import type { Logger } from 'pino';

/** Whether the encoder variant in use (`variantId`: the job's, or the one the studio chose) is marked to load on the CPU. */
export const encoderMayRunOnCpu = (
  manifest: Manifest | undefined,
  variantId: string | undefined,
): boolean =>
  manifest?.sources?.[TEXT_ENCODER_ROLE] !== undefined &&
  roleVariant(manifest, TEXT_ENCODER_ROLE, variantId).cpu === true;

/**
 * Whether a model's text encoder runs on the CPU: the setting says `cpu` for the model AND the encoder
 * variant in use (`variantId`: the job's, or the one the studio chose) has `cpu`. A stored `cpu` counts only while that
 * holds: a hand-edited config.json, a withdrawn flag, or an encoder file that was never shown to load there would otherwise
 * move the encoder with no switch in the UI to see or undo it. The ONE test: the job's graph and the part table both read it.
 */
export const encoderOnCpuOf = (
  manifest: Manifest | undefined,
  variantId: string | undefined,
  config: StudioConfig,
): boolean =>
  manifest !== undefined &&
  config.devices.textEncoder[manifest.id] === 'cpu' &&
  encoderMayRunOnCpu(manifest, variantId);

/** The variant of each role a model loads; with `ignoreStored` the studio's own pick, whatever the user stored. */
export type ChosenVariantsOf = (
  model: ModelId,
  ignoreStored?: boolean,
) => Readonly<Record<string, string>>;

/** What {@link variantPick} reads. */
interface VariantPickDeps {
  settings: SettingsStore;
  bus: EventBus;
  log: Logger;
  /** Aborted when the studio stops: the variant cache reads, tells and logs nothing after it. */
  stopping: AbortSignal;
  /** The adapters as registered: the variant pick looks for the files of every one. */
  registered: Pick<AdapterRegistry, 'list'>;
  /** What looks for a file under a model root; the studio's own reader unless a test holds a look in flight. */
  files?: Pick<ModelFiles, 'locate'>;
}

/** The ONE variant pick of the studio: what a job loads, a files view shows and the hardware report names. */
export interface VariantPick {
  /** The variant of each role `model` loads at a GPU of `gpuTotalMb` (`chosenVariantsOf`); no I/O. */
  readonly variantsOf: (
    manifest: Manifest | undefined,
    model: ModelId,
    gpuTotalMb: number | null,
    ignoreStored?: boolean,
  ) => Readonly<Record<string, string>>;
  /**
   * Hands the pick the reader of the card's NVIDIA compute capability (null while unread): a file the card cannot run is never picked. The hardware
   * reader judges the models by this pick, so it hands its own reading over once built.
   */
  readonly readCard: (computeCap: () => number | null) => void;
  /** Changes whenever the user's choices or the files on disk change what {@link variantsOf} answers. */
  readonly key: () => string;
  /** The files of a manifest that are whole, as the cache last read them: no file system call (`cachedPresence`). */
  readonly presence: (manifest: Manifest) => FilePresence[];
}

/**
 * Starts the variant pick: it reads the cached answer about the files on disk (`makeWholeVariants`), never the disk. Its first
 * reading starts here, off the first request, and the events of a download, a delete and a change of the model folders renew it.
 */
export const variantPick = ({
  settings,
  bus,
  log: studioLog,
  stopping,
  registered,
  files = makeModelFiles(),
}: VariantPickDeps): VariantPick => {
  const log = studioLog.child({ module: 'models' });
  let moved = 0;
  const wholeVariants = makeWholeVariants({
    presence: makePresence({
      files,
      roots: () => catalogRoots(settings.config()),
      queued: () => false,
    }),
    manifests: () => registered.list().map((adapter) => adapter.manifest),
    // the pick may have moved: the views that show the chosen files read them again
    changed: (models) => {
      moved += 1;
      bus.publish({ type: 'models.files', data: { models: [...models] } });
    },
    onError: (error) => {
      log.warn({ err: error }, 'cannot look for the model files');
    },
    signal: stopping,
  });
  keepWholeVariantsFresh({
    bus,
    cache: wholeVariants,
    rootsKey: () => modelRootsKey(settings.config()),
  });
  void wholeVariants.refresh();
  let computeCap: () => number | null = () => null;
  return {
    readCard: (read) => {
      computeCap = read;
    },
    variantsOf: (manifest, model, gpuTotalMb, ignoreStored = false) =>
      chosenVariantsOf(
        manifest,
        ignoreStored ? undefined : settings.config().models.variants[model],
        { gpuTotalMb, computeCap: computeCap() },
        wholeVariants.whole,
      ),
    key: () => JSON.stringify([settings.config().models.variants, moved, computeCap()]),
    presence: cachedPresence(wholeVariants.whole),
  };
};

/** What {@link submitSupport} reads. */
interface SubmitSupportDeps {
  settings: SettingsStore;
  pick: VariantPick;
  /** The adapters as registered: a job's model is read from its manifest. */
  registered: Pick<AdapterRegistry, 'get'>;
  /** The GPU memory local models are judged against now (the hardware reader's budget). */
  gpuBudgetMb: () => number | null;
  /**
   * What a test replaces: the guard in place of the studio's own (`missingFiles`, for a test whose model files are not on disk), and
   * the procedures' model files as the catalog lists them (`models.postprocess`; a test world's are shrunk).
   */
  overrides: Pick<WireContext, 'missingFiles' | 'models'>;
}

/** What a submit and a warm-up read: where the movable parts of a job run, which files it loads, and the guard that finds them missing. */
export const submitSupport = ({
  settings,
  pick,
  registered,
  gpuBudgetMb,
  overrides,
}: SubmitSupportDeps) => {
  const manifestOf = (model: ModelId) => registered.get(model)?.manifest;
  const placement = (job: ResolvedJob): RunPlacement => ({
    textEncoder: encoderOnCpuOf(
      manifestOf(job.model),
      job.files?.[TEXT_ENCODER_ROLE]?.variant,
      settings.config(),
    )
      ? 'cpu'
      : 'gpu',
  });
  const files = makeModelFiles();
  const roots = () => catalogRoots(settings.config());
  const chosenVariants: ChosenVariantsOf = (model, ignoreStored) =>
    pick.variantsOf(manifestOf(model), model, gpuBudgetMb(), ignoreStored);
  const procedures = overrides.models?.postprocess;
  const missingFiles =
    overrides.missingFiles ??
    makeMissingFiles({
      locate: (root, folder, name) => files.locate(root, folder, name),
      roots,
      manifestOf,
      // the guard looks for the file the pick runs, as `models.files` lists it
      procedures: () =>
        withHelperPicks(
          procedures ?? POSTPROCESS_MODELS,
          helpersSettingsOf(settings.config()),
          roots(),
        ),
    });
  return { placement, chosenVariants, missingFiles, cachedPresence: pick.presence };
};

/**
 * A procedure's submit judged on a fresh memory reading: the frame's model names the engine the procedure runs on (its parts are
 * noted before the reading).
 */
export const onFramesEngine =
  <Request extends { frameId: Frame['id'] }, Result>(
    frames: RouterContext['stores']['frames'],
    modelMemory: RouterContext['modelMemory'],
    submit: (request: Request) => Promise<Result>,
  ) =>
  (request: Request): Promise<Result> => {
    const frame = frames.findById(request.frameId);
    return modelMemory.submit.during(
      frame !== undefined && 'model' in frame ? frame.model : undefined,
      () => submit(request),
    );
  };
