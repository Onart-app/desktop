import { AppError, DOOR_REFUSAL, parseHelperId } from '@onart/contracts';
import {
  conflictRefusal,
  entryFiles,
  HELPER_KIND_TABLE,
  isSeveralFiles,
  kindOfTarget,
  pickRefusal,
  primaryFolderOf,
  runnerOfFile,
} from '@onart/core';
import type { RouterContext } from './router-context.ts';
import { HELPER_SEED, makeSharpPixelSteps, placedHelper, POSTPROCESS_MODELS } from '@onart/infra';

import { helpersSettingsOf } from './settings-helpers.ts';

import type {
  DegridMode,
  Frame,
  Ground,
  HelperId,
  HelperKind,
  HelperRow,
  HelpersSettings,
  PostProcessHelper,
} from '@onart/contracts';
import type {
  ChooseHelper,
  EntryFile,
  HelperCatalog,
  ModelRoot,
  PostProcessModelSource,
} from '@onart/core';

/** The settings' pick of `kind`, unless it names a file that cannot be picked (`pickRefusal`): that reads as the default, as a stale pick does. */
const pickIn = (kind: HelperKind, picks: HelpersSettings): string | undefined => {
  const picked = kind === 'preview-decoder' ? undefined : picks[kind];
  return picked === undefined || pickRefusal(kind, picked) !== undefined ? undefined : picked;
};

/**
 * The seed's model of several files a pick names (the pick is the primary's path under its runner's primary folder): its files by role
 * with the place the engine reads each from. `undefined` for a name that is no such model.
 */
const severalOf = (kind: HelperKind, file: string): EntryFile[] | undefined => {
  const entry = HELPER_SEED.find(
    (one) =>
      one.kind === kind && isSeveralFiles(one) && one.file.toLowerCase() === file.toLowerCase(),
  );
  return entry === undefined ? undefined : entryFiles(entry);
};

/** The picked file of `kind` where the engine reads it: the kind's own folder first (a name two folders hold is the kind's), else the files of a model of several files. */
const pickedPlace = (kind: HelperKind, file: string, roots: readonly ModelRoot[]) => {
  const own = placedHelper(roots, HELPER_KIND_TABLE[kind].folder, file);
  if (own !== undefined) {
    return { files: undefined, placed: own };
  }
  const files = severalOf(kind, file);
  const [primary] = files ?? [];
  const placed =
    primary === undefined ? undefined : placedHelper(roots, primary.folder, primary.file);
  return placed === undefined ? undefined : { files, placed };
};

/**
 * The post-processing models as `models.files` lists them once the user's picks are in: the model of a kind he picked a file for
 * (`helpers.upscaler`, `helpers.cutout`, `helpers.restorer`) is that file, found where the engine reads it (a model of several files
 * with every file of it); a pick no root holds, or one that names the default's own file, leaves the studio's model as it was. A
 * picked file has no pinned source: it counts as present by name and size. Reads one `stat` per root and pick.
 */
export function withHelperPicks(
  models: readonly PostProcessModelSource[],
  picks: HelpersSettings,
  roots: readonly ModelRoot[],
): PostProcessModelSource[] {
  return models.map((model) => {
    const kind = kindOfTarget(model.kind);
    const picked = kind === undefined ? undefined : pickIn(kind, picks);
    if (
      kind === undefined ||
      picked === undefined ||
      picked.toLowerCase() === model.file.toLowerCase()
    ) {
      return model;
    }
    const file = picked.replaceAll('\\', '/');
    const found = pickedPlace(kind, file, roots);
    if (found === undefined) {
      return model;
    }
    const companions = (found.files ?? []).filter((one) => !one.primary);
    return {
      kind: model.kind,
      file: file.split('/').at(-1) ?? file,
      local: found.placed,
      ...(companions.length === 0
        ? {}
        : {
            companions: companions.map((one) => ({
              role: one.role,
              file: one.file,
              folder: one.folder,
              bytes: one.bytes ?? 0,
              sha256: one.sha256 ?? '',
            })),
          }),
    };
  });
}

/** What {@link makeChooseHelper} reads. */
export interface ChooseHelperDeps {
  /** The rows and the pick of each kind. */
  catalog: Pick<HelperCatalog, 'pickOf' | 'snapshot'>;
  /** The sha256 of a file under a model folder, hashed once (`ModelFilesRoutes.hashOf`). */
  hashOf: (folder: string, name: string) => Promise<string | undefined>;
  /**
   * The sha256 the studio's own file of `kind` pins (`POSTPROCESS_MODELS`): what the frame key has always meant. Never the crown,
   * which may move to another file while the children of this one stay.
   */
  seedSha256: (kind: HelperKind) => string | undefined;
  /** Told the model each press chose, before its job is queued (the memory tables the part of a kind with no default). */
  onChosen?: ((kind: HelperKind, helper: PostProcessHelper) => void) | undefined;
}

/** The row's file as a helper of a job: its sha256 (read from the file when the row has none), runner and the room its gate asks. */
const helperOfRow = async (
  row: HelperRow,
  hashOf: ChooseHelperDeps['hashOf'],
): Promise<PostProcessHelper> => {
  const { runner } = row;
  if (runner === 'previewer') {
    throw new AppError('INTERNAL', `${row.id} is no model a procedure runs`, {
      details: { id: row.id },
    });
  }
  const parts = row.file.split('/');
  const name = parts.pop() ?? row.file;
  const sha256 = row.sha256 ?? (await hashOf([primaryFolderOf(runner), ...parts].join('/'), name));
  if (sha256 === undefined) {
    throw new AppError('INTERNAL', `Cannot read ${row.file} to tell which model it is`, {
      details: { id: row.id },
    });
  }
  return {
    file: row.file,
    runner,
    name: row.name,
    sha256,
    ...(row.companions === undefined
      ? {}
      : {
          companions: Object.fromEntries(
            row.companions.map(({ role, file, sha256: pinned }) => [
              role,
              { file, sha256: pinned },
            ]),
          ),
        }),
    ...(row.activationMb === undefined ? {} : { activationMb: row.activationMb }),
  };
};

/** The files a row lacks, as a refusal names them: each absent role with its file's name (the row's file when it names none). */
const absentFilesOf = (row: HelperRow): { role: string; name: string }[] =>
  (row.absent ?? []).map((role) => ({
    role,
    name: row.companions?.find((one) => one.role === role)?.file ?? row.file,
  }));

/**
 * Whether the model a press would run is gone: a row a call names that is not on this PC (or is of another kind), or the user's pick, whose
 * file has gone from this PC, which reads as gone and is never swapped for another model.
 */
const isGone = (kind: HelperKind, id: HelperId | undefined, row: HelperRow | undefined): boolean =>
  id === undefined
    ? row !== undefined && row.state.state !== 'present'
    : row?.state.state !== 'present' || parseHelperId(id).kind !== kind;

/** The refusal of a press whose model is gone: the missing file, and for a model of several files the file of it that lacks, not the row. */
const goneRefusal = (kind: HelperKind, name: string, row: HelperRow | undefined) => {
  const lacking = row === undefined ? [] : absentFilesOf(row);
  return conflictRefusal(
    DOOR_REFUSAL.modelFiles,
    `The model file is not on disk: ${lacking.map((one) => one.name).join(', ') || name}`,
    {
      model: HELPER_KIND_TABLE[kind].target,
      files: lacking.length > 0 ? lacking : [{ role: HELPER_KIND_TABLE[kind].target, name }],
    },
  );
};

/**
 * core's `ChooseHelper` over the catalog: the model a press runs is the kind's pick (the catalog's `pickOf`: with none, the installed
 * model ranked first, and none when nothing is installed; a pick whose file is gone is refused as a missing file, never swapped), or the
 * row a call names, which must be on this PC and one that can be picked. The default is told apart (`byDefault`:
 * the content of the seed's pinned file, whoever wears the crown), so the frame key never names it. A file the catalog has no hash
 * for (a hand-placed one) is hashed once.
 */
export const makeChooseHelper =
  ({ catalog, hashOf, seedSha256, onChosen }: ChooseHelperDeps): ChooseHelper =>
  async (kind: HelperKind, id) => {
    const refused = id === undefined ? undefined : pickRefusal(kind, parseHelperId(id).file);
    if (refused !== undefined) {
      throw conflictRefusal(refused, `The cut-out node cannot run ${id ?? ''} from a subfolder`, {
        model: HELPER_KIND_TABLE[kind].target,
      });
    }
    const row =
      id === undefined
        ? (await catalog.pickOf(kind)).row
        : (await catalog.snapshot({ cached: true })).rows.find((one) => one.id === id);
    if (isGone(kind, id, row)) {
      throw goneRefusal(kind, row?.file ?? id ?? '', row);
    }
    if (row === undefined) {
      return undefined;
    }
    const helper = await helperOfRow(row, hashOf);
    onChosen?.(kind, helper);
    return { helper, byDefault: helper.sha256 === seedSha256(kind) };
  };

/**
 * The helper model the settings pick for `kind`, as the memory window reads it before any press: the pick's file when a root holds it,
 * with its runner and size; `undefined` when nothing is picked or no root holds it (the kind's default, whose graph names no helper).
 * Reads one `stat` per root, as `withHelperPicks` does; the roots are asked for only when something is picked.
 */
export function pickedHelperOf(
  kind: HelperKind,
  picks: HelpersSettings,
  roots: () => readonly ModelRoot[],
):
  | {
      readonly helper: Pick<PostProcessHelper, 'file' | 'runner' | 'companions'>;
      /** The primary file's size. */
      readonly bytes: number;
      /** Every file of the model with its size (the primary's too), where it is more than one. */
      readonly files?: readonly { readonly file: string; readonly bytes: number }[];
    }
  | undefined {
  const picked = pickIn(kind, picks);
  if (picked === undefined) {
    return undefined;
  }
  const file = picked.replaceAll('\\', '/');
  const found = pickedPlace(kind, file, roots());
  // the pick is a file name, so its architecture and runner are the seed's for that file (what the catalog's row runs it by)
  const entry = HELPER_SEED.find(
    (one) => one.kind === kind && one.file.toLowerCase() === file.toLowerCase(),
  );
  const runner = runnerOfFile(kind, file, entry?.runner, entry?.architecture);
  if (found === undefined || runner === 'previewer') {
    return undefined;
  }
  const companions = (found.files ?? []).filter((one) => !one.primary);
  return {
    helper: {
      file,
      runner,
      ...(companions.length === 0
        ? {}
        : {
            companions: Object.fromEntries(
              companions.map((one) => [one.role, { file: one.file, sha256: one.sha256 ?? '' }]),
            ),
          }),
    },
    bytes: found.placed.bytes,
    ...(companions.length === 0
      ? {}
      : {
          files: [
            { file, bytes: found.placed.bytes },
            ...companions.map((one) => ({ file: one.file, bytes: one.bytes ?? 0 })),
          ],
        }),
  };
}

/**
 * What a procedure's submit reads beside the queue: the model of a press, the degrid setting at each press and the ground reader of a whiten
 * (the picture of a frame filed before the ground was kept, read through the one reader of stored pictures).
 */
export const helperDoorsOf = ({
  helperHub,
  modelFiles,
  settings,
  stores,
  modelMemory,
}: Pick<RouterContext, 'helperHub' | 'modelFiles' | 'settings' | 'stores' | 'modelMemory'>): {
  chooseHelper: ChooseHelper;
  degrid: () => DegridMode;
  groundOf: (frame: Frame) => Promise<Ground>;
} => ({
  chooseHelper: makeChooseHelper({
    catalog: helperHub.catalog,
    hashOf: (folder, name) => modelFiles.hashOf(folder, name),
    onChosen: (kind, helper) => {
      if (kind === 'restorer') {
        modelMemory.noteRestorer({ helper });
      }
      modelMemory.noteHelper(kind, helper);
    },
    seedSha256: (kind) =>
      POSTPROCESS_MODELS.find((model) => model.kind === HELPER_KIND_TABLE[kind].target)?.source
        .sha256,
  }),
  degrid: () => helpersSettingsOf(settings.config()).degrid ?? 'auto',
  groundOf: async (frame) => groundSteps.ground(await stores.frameBytes.read(frame)),
});

const groundSteps = makeSharpPixelSteps();
