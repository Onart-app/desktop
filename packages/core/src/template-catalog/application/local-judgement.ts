import { installPlace, pinnedUrl } from '../../hub/index.ts';
import { reasonOf } from '../domain/cause.ts';
import { labelOf } from '../domain/local-draft.ts';
import { judgeLocal } from '../domain/local-model.ts';

import type {
  DiffusionCause,
  FamilyFrom,
  FileSignature,
  HubInstall,
  LocalFolder,
  TemplateEntry,
} from '@onart/contracts';
import type { LocalDraft } from '../domain/local-draft.ts';

// What a file of his own, or a checkpoint installed from Hugging Face, comes to in the catalog: one judgement over the rules of a file.

/** A model file of his own as the catalog shows it: a model that runs (`entry`), or a row with the reason it does not. */
export interface LocalModel {
  readonly id: string;
  /** The file's own title, else its name without the extension. */
  readonly label: string;
  readonly file: string;
  readonly folder: LocalFolder;
  readonly bytes: number;
  /** The model the file makes: absent while its hash is being counted and for a file that cannot run. */
  readonly entry?: TemplateEntry;
  /** Why there is no `entry` (`cause.ts`). */
  readonly reason?: string;
  /** With `reason`: the same reason as a code. */
  readonly cause?: DiffusionCause;
  readonly family?: string;
  readonly familyFrom: FamilyFrom;
  readonly candidates: readonly string[];
  readonly similar?: string;
  readonly architecture?: string;
  /** With `reason`: a part of a model, a format the engine does not read, or a family it waits for. */
  readonly refusal?: 'part' | 'format' | 'engine';
  /** Set on a checkpoint installed from this Hugging Face repo (a model of `hub` source, not a file of his own). */
  readonly repo?: string;
}

/** A checkpoint the studio installed from Hugging Face: the id of the model it makes, and the record it is made from. */
export interface InstalledCheckpoint {
  readonly id: string;
  readonly record: HubInstall;
}

/** What a file is judged against: the families, the generic graph and the user's choice for this file. */
export interface FileContext {
  readonly entries: readonly TemplateEntry[];
  readonly generic: TemplateEntry;
  readonly chosen: string | undefined;
  readonly waiting: readonly FileSignature[];
  readonly gguf: boolean;
}

/** The reason of a file whose hash is being counted. */
const hashing = (): { reason: string; cause: DiffusionCause } => {
  const { text, cause } = reasonOf('hashing');
  return { reason: text, cause };
};

/**
 * The place an installed checkpoint lies in and the name the engine lists it by: `<loader folder>/hf/<owner>/<repo>/<dirs>` and
 * `hf\<owner>\<repo>\<dirs>\<name>`. `undefined` for a record whose path the studio cannot save (a record written by hand).
 */
export function placeOfInstall(record: HubInstall): { folder: string; file: string } | undefined {
  try {
    const { dir, name } = installPlace(
      record.repo,
      record.path,
      record.path.toLowerCase().endsWith('.gguf') ? '.gguf' : '.safetensors',
    );
    return { folder: `${record.folder}/${dir}`, file: [...dir.split('/'), name].join('\\') };
  } catch {
    return undefined; // a record no door of ours wrote: it makes no model
  }
}

/** A draft as the catalog shows it: a model when its family gives a graph and its hash is known, else a row with the reason. */
export function judgeDraft(
  draft: LocalDraft,
  context: FileContext,
  twoFolders: boolean,
): LocalModel {
  const { id, folder, file: name, bytes } = draft;
  const verdict = judgeLocal(draft, context, twoFolders);
  const base = {
    id,
    label: labelOf(draft),
    file: name,
    folder,
    bytes,
    ...(draft.pinned === undefined ? {} : { repo: draft.pinned.repo }),
    familyFrom: verdict.familyFrom,
    candidates: verdict.candidates,
    ...(verdict.family === undefined ? {} : { family: verdict.family }),
    ...(verdict.similar === undefined ? {} : { similar: verdict.similar }),
    ...(verdict.refusal === undefined ? {} : { refusal: verdict.refusal }),
    ...(draft.read.spec?.architecture === undefined
      ? {}
      : { architecture: draft.read.spec.architecture }),
  };
  if (verdict.entry === undefined) {
    const { text, cause } =
      verdict.cause === undefined
        ? reasonOf('unread')
        : { text: verdict.reason ?? '', cause: verdict.cause };
    return { ...base, reason: text, cause };
  }
  return draft.sha256 === undefined ? { ...base, ...hashing() } : { ...base, entry: verdict.entry };
}

/**
 * An installed checkpoint as the catalog shows it: judged from its record by the rules of a file of his own, with the repo's verified
 * hash and the file as a pinned URL. It has no family choice (its family is read from its header, as a Diffusers repo's would be); a
 * record whose path cannot be saved makes none.
 */
export function judgeInstalled(
  { id, record }: InstalledCheckpoint,
  context: FileContext,
): LocalModel | undefined {
  const place = placeOfInstall(record);
  return place === undefined
    ? undefined
    : judgeDraft(
        {
          id,
          folder: record.folder,
          file: place.file,
          bytes: record.bytes,
          sha256: record.sha256,
          read: record.read,
          pinned: {
            repo: record.repo,
            url: pinnedUrl(record.repo, record.revision, record.path),
            folder: place.folder,
          },
        },
        context,
        false,
      );
}
