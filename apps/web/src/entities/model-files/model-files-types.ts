import { w } from '../../shared/i18n/index.ts';

import type { FitTier, ModelFileRef } from '@onart/contracts';

/** What an accepted change of a variant says: the server reads it when a task starts. */
export const NEXT_TASK: string = (() => w().web.entities.modelFiles.nextTask)();

/** The key of a role's setting (`target/role`): the optimistic state of a variant pick is kept by it. */
export const roleKey = (target: string, role: string): string => `${target}/${role}`;

/** What the user sees of one file. */
export type FileKind = 'present' | 'missing' | 'queued' | 'downloading' | 'damaged' | 'failed';

/** A failed download as the session store keeps it. */
export interface FileFailure {
  reason: string;
  message: string;
}

/** What a file is among the variants of its role: the word of the row's variant column, the pick, the crown and the fit. */
export interface VariantFacts {
  /** «INT8». */
  label: string;
  /** The file a job would load: the user's pick, else the studio's. */
  chosen: boolean;
  /** The file the studio itself would pick for this PC, whatever is stored (the crown). */
  recommended: boolean;
  /** How the model fits this PC with this file chosen (the row's bar); absent for a studio that does not say. */
  fit?: FitTier;
  /** This PC's card cannot run the file: it is listed with its mark and cannot be picked. */
  unsupported: boolean;
}

/**
 * One file row: a variant of a role (every one the manifest lists, here or not), or the one file of a role with no variants. Presence is the
 * row's ink (`present`), so no word says «є» or «немає»: `word` is only the state the size cannot say.
 */
export interface FileRow {
  key: string;
  ref: ModelFileRef;
  name: string;
  kind: FileKind;
  /** On disk and whole. */
  present: boolean;
  /** «у черзі», «42%», «пошкоджено», «не вдалося»; null for a file that is there or simply not there. */
  word: string | null;
  size: string;
  /** The hover text: the full path of a file that is there (a damaged copy's reason on a second line), `folder\name` of one that is not, a failure's raw message. */
  title: string;
  /** The damaged copy's path, for «Копіювати шлях». */
  copyPath: string | null;
  /** Where a file that is here lies in a root the studio writes (what `models.deleteFile` names); null for a missing or damaged file and for a read-only root's (Comfy Desktop's); a file of his own is here too. */
  place: { root: string; path: string } | null;
  /** The file is here in a root another program owns, read only. */
  readOnly: boolean;
  /** A download would send it: missing and not queued (a failed one included), never present, queued or damaged. */
  downloadable: boolean;
  /** The file is one the user placed in his folders (`origin` `local`): no download; the hand follows its name, and «Видалити» goes by `place` like any file. */
  local: boolean;
  /** The labels of the other installed models that need this very file (a shared encoder or VAE); absent when none does. */
  usedBy?: readonly string[] | undefined;
  bytes: number;
  /** The variant facts; null for a role with no variants (post-processing). */
  variant: VariantFacts | null;
}

/** The files of one role: its name as a head, the rows in the manifest's order. */
export interface RoleGroup {
  role: string;
  /** «Модель», «Кодувальник тексту», «VAE». */
  name: string;
  /** More than one variant: a row is a choice. */
  choosable: boolean;
  rows: FileRow[];
}

/** One target (a model or a post-processing model) with its roles. */
export interface TargetView {
  id: string;
  /** A model (it has a card in the «Моделі зображень» catalog) or a post-processing model. */
  kind: 'model' | 'postprocess';
  name: string;
  /** «у черзі», «42%», «пошкоджено», «не вдалося» of the chosen files; null when nothing is on its way or wrong. */
  word: string | null;
  /** The roles in the manifest's order. */
  roles: RoleGroup[];
}

/** What the section draws, as plain data (`modelFilesView`). */
export interface ModelFilesView {
  groups: TargetView[];
}

/** What the view needs besides the files. */
export interface ModelsContext {
  /** Names of the models, by id (`models.list`); an id with no name shows as itself. */
  names: Readonly<Record<string, string>>;
  /** The last failure of each file, by `modelFileKey`. */
  failures: Readonly<Record<string, FileFailure>>;
  /**
   * The variant each model picked per role (`settings.models.variants`, with a pick on its way applied; only roles with a pick have an entry):
   * a role with no entry, or an id the listing does not have, loads the studio's own pick, and its «Авто» is lit. Absent
   * (the settings not read yet): the listing's own `chosen` flags decide and no head says «Авто».
   */
  variants?: Readonly<Record<string, Readonly<Record<string, string>>>> | undefined;
}
