import { catalogRoleKind, PREVIEW_DECODER } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { failureLine, formatGb, formatPercent, modelFileKey } from '../../shared/lib/index.ts';
import { byRole, chosenOf, placeOf, variantFactsOf } from './model-files-variants.ts';

import type { RoleFiles } from './model-files-variants.ts';
import type {
  FileFailure,
  FileKind,
  FileRow,
  ModelFilesView,
  ModelsContext,
  RoleGroup,
  TargetView,
} from './model-files-types.ts';
import type { ModelFileInfo, ModelFileRef, ModelTargetFiles } from '@onart/contracts';

export { NEXT_TASK, roleKey } from './model-files-types.ts';
export type {
  FileFailure,
  FileRow,
  ModelFilesView,
  ModelsContext,
  RoleGroup,
} from './model-files-types.ts';

/** The head of a group of a model's files, by the kind of its role (`RoleKind`): what the role's files are for. */
const roleWords = () =>
  ({
    diffusion: words().roles.diffusion,
    encoder: w().common.textEncoder,
    vae: 'VAE',
    checkpoint: words().roles.checkpoint,
    addon: words().roles.addon,
  }) as const;

/** The name the user knows a post-processing model (or the preview decoder, listed beside them) by. */
const POSTPROCESS_NAMES: Readonly<Record<string, string>> = {
  get 'upscale-2048'() {
    return w().common.upscale;
  },
  get cutout() {
    return w().common.cutout;
  },
  get [PREVIEW_DECODER]() {
    return w().web.shared.lib.engineWords.previewDecoderName;
  },
};

const words = () => w().web.entities.modelFiles;

function fileKindOf(file: ModelFileInfo, failure: FileFailure | undefined): FileKind {
  if (file.download !== undefined) {
    return file.download.state;
  }
  if (file.status.state === 'missing') {
    return failure === undefined ? 'missing' : 'failed';
  }
  return file.status.state;
}

/**
 * The words a file's state is said in, wherever a screen names it: a file row, a group head, the «Чіткі превʼю» row. `absent` is
 * the note of a file that a switch needs and is not here.
 */
export const FILE_STATE_WORDS = {
  get queued(): string {
    return words().state.queued;
  },
  get damaged(): string {
    return words().state.damaged;
  },
  get failed(): string {
    return words().state.failed;
  },
  get absent(): string {
    return words().state.absent;
  },
};

/** What the size cannot say; a file that is there or just not there has no word. */
const wordsOfKind = (): Readonly<Record<FileKind, string | null>> => ({
  present: null,
  missing: null,
  queued: FILE_STATE_WORDS.queued,
  downloading: null,
  damaged: FILE_STATE_WORDS.damaged,
  failed: FILE_STATE_WORDS.failed,
});

/** The hover text of a file (what the ink and the word leave out) and the path to copy. */
interface FileFacts {
  title: string;
  copyPath: string | null;
}

function factsOf(file: ModelFileInfo, failure: FileFailure | undefined): FileFacts {
  const status = file.status;
  if (status.state === 'missing') {
    // a failed download says why in words; the raw message follows it, never as text on the page
    return {
      title:
        failure === undefined
          ? `${file.folder}\\${file.name}`
          : [failureLine(failure.reason), failure.message].filter((line) => line !== '').join('\n'),
      copyPath: null,
    };
  }
  return status.state === 'damaged'
    ? { title: `${status.path}\n${words().damage[status.reason]}`, copyPath: status.path }
    : { title: status.path, copyPath: null };
}

/** The file a row sends: its target and role, and the variant when the role has them. */
const refOfFile = (target: string, file: ModelFileInfo): ModelFileRef =>
  file.variant === undefined
    ? { target, role: file.role }
    : { target, role: file.role, variant: file.variant.id };

function fileRowOf(
  target: string,
  file: ModelFileInfo,
  chosen: ModelFileInfo,
  failure: FileFailure | undefined,
): FileRow {
  const kind = fileKindOf(file, failure);
  const local = file.variant?.origin === 'local';
  const { title, copyPath } = factsOf(file, failure);
  const percent = file.download?.percent ?? 0;
  return {
    key: modelFileKey(target, file.role, file.variant?.id),
    ref: refOfFile(target, file),
    name: file.name,
    kind,
    present: kind === 'present',
    word: kind === 'downloading' ? formatPercent(percent) : wordsOfKind()[kind],
    size: formatGb(file.bytes),
    title,
    copyPath,
    // a file of his own is never fetched, and he may delete it from a root the studio writes (it goes to the Recycle Bin)
    place: placeOf(file),
    readOnly: kind === 'present' && file.status.state === 'present' && file.status.readOnly,
    downloadable: !local && (kind === 'missing' || kind === 'failed'),
    local,
    ...(file.usedBy === undefined ? {} : { usedBy: file.usedBy }),
    bytes: file.bytes,
    variant: variantFactsOf(file, chosen),
  };
}

/**
 * The word of a group's head, from its chosen files: the share downloaded (the studio's figure for the whole download, `run` of the file
 * that runs, the one the downloads list says), «у черзі», «не вдалося», «пошкоджено»; null when nothing is on its way or wrong.
 */
function wordOf(
  rows: readonly FileRow[],
  running: NonNullable<ModelFileInfo['download']> | undefined,
): string | null {
  const count = (kind: FileKind): number => rows.filter((row) => row.kind === kind).length;
  if (running !== undefined && count('downloading') > 0) {
    return formatPercent(running.run.percent);
  }
  if (count('queued') > 0) {
    return FILE_STATE_WORDS.queued;
  }
  if (count('failed') > 0) {
    return FILE_STATE_WORDS.failed;
  }
  return count('damaged') > 0 ? FILE_STATE_WORDS.damaged : null;
}

/** The name of a target: the model's own (`names`, by id), the post-processing's fixed one, or the id. */
export const targetName = (id: string, names: Readonly<Record<string, string>>): string =>
  names[id] ?? POSTPROCESS_NAMES[id] ?? id;

/** The download of the first of these files that runs now, which carries the figure of the model's whole download. */
const runningOf = (files: readonly ModelFileInfo[]): ModelFileInfo['download'] =>
  files.find((file) => file.download?.state === 'downloading')?.download;

/** The head of a role's group: its kind's word, else the role's own name. */
export function roleName(roles: ModelTargetFiles['roles'], role: string): string {
  const kind = catalogRoleKind(roles === undefined ? {} : { roles }, role);
  return kind === undefined ? role : roleWords()[kind];
}

/** One role: every variant of it a row, here or not, in the manifest's order. */
function roleGroupOf(
  target: ModelTargetFiles,
  files: RoleFiles,
  chosen: ModelFileInfo,
  ctx: ModelsContext,
): RoleGroup {
  return {
    role: chosen.role,
    name: roleName(target.roles, chosen.role),
    choosable: files.length > 1 && chosen.variant !== undefined,
    rows: files.map((file) =>
      fileRowOf(
        target.id,
        file,
        chosen,
        ctx.failures[modelFileKey(target.id, file.role, file.variant?.id)],
      ),
    ),
  };
}

/** Models first, then the post-processing, each in the order the studio lists them. */
const ordered = (targets: readonly ModelTargetFiles[]): ModelTargetFiles[] => [
  ...targets.filter((target) => target.kind === 'model'),
  ...targets.filter((target) => target.kind === 'postprocess'),
];

/**
 * The «Моделі» section's layout for the studio's file listing: one group per model, then per
 * post-processing model, each with a group per role and a row per file of the role. A model lists every variant of a role, here or not,
 * so the page can pick, download and stop each; the word of a group follows the files the model would load (`ctx.variants`), a variant nobody chose
 * does not make the model «завантажується».
 */
export function modelFilesView(
  targets: readonly ModelTargetFiles[],
  ctx: ModelsContext,
): ModelFilesView {
  const groups = ordered(targets)
    .filter((target) => target.files.length > 0)
    .map((target): TargetView => {
      const roles = byRole(target.files).map((files) => ({
        files,
        chosen: chosenOf(target.id, files, ctx),
      }));
      const groupsOfRoles = roles.map(({ files, chosen }) =>
        roleGroupOf(target, files, chosen, ctx),
      );
      const chosenRows = groupsOfRoles.flatMap((role) =>
        role.rows.filter((row) => row.variant === null || row.variant.chosen),
      );
      return {
        id: target.id,
        kind: target.kind,
        name: targetName(target.id, ctx.names),
        word: wordOf(chosenRows, runningOf(roles.map((role) => role.chosen))),
        roles: groupsOfRoles,
      };
    });
  return { groups };
}

/**
 * The word of each model's group in the listing («у черзі», «42%», «не вдалося»; null where nothing runs), by model id: what the catalog's rows and a model's
 * page say of a download, from the layout a model's files draw. The picks of variants are not needed: the word follows the files.
 */
export function groupWords(
  targets: readonly ModelTargetFiles[],
  session: Pick<ModelsContext, 'failures'>,
): Map<string, string | null> {
  const { groups } = modelFilesView(targets, { ...session, names: {} });
  return new Map(groups.map((group) => [group.id, group.word]));
}
