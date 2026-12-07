// Deleting what the studio downloaded: the pure plan over an inventory the server builds at the
// call. Files are identified by where they lie (root and path under it); the plan keeps what another model needs, what is not the
// studio's, and refuses while a job or the helper needs a file that would go.

/** A file's identity: its root and its path under it, lower case, `/` between segments. */
export type FileKey = string;

/** The key of the file at `path` (under `root`). */
export const fileKey = (root: string, path: string): FileKey =>
  `${root.replace(/[\\/]+$/, '')}/${path}`.replaceAll('\\', '/').toLowerCase();

/** What kind of model a file belongs to; the answer's wording and the events follow it. */
export type DeletionKind = 'diffusion' | 'llm' | 'lora' | 'helper';

/**
 * Whether a file is the studio's to delete: `ours` (it lies in a writable root and is a download we can prove: an origin record
 * names it or its sha256 is a manifest's pinned one), `read-only` (a root the studio only reads: one on the guarded drive), `not-ours`
 * (hand-placed, or a file at a pinned name with another hash).
 */
export type Ownership = 'ours' | 'read-only' | 'not-ours';

/** Which model's role a file fills, for the events that tell the files view to read again. */
export interface FileRef {
  readonly model: string;
  readonly role: string;
  readonly variant?: string | undefined;
}

/** One file on disk the plan may meet. */
export interface InventoryFile {
  readonly key: FileKey;
  readonly kind: DeletionKind;
  /** The root it lies in, as the catalogs spell it. */
  readonly root: string;
  /** Its path under the root, `/` between segments. */
  readonly path: string;
  /** The name the lists show: the file name («Дифузія»), the installed id («LLM»), the catalog name («LoRA»). */
  readonly name: string;
  readonly bytes: number;
  readonly sha256?: string | undefined;
  /** An «LLM» file that is a vision projector, as the catalog read it (the header, else the name). */
  readonly projector?: true | undefined;
  readonly ownership: Ownership;
  /** The roles of «Дифузія» models this file fills. */
  readonly refs?: readonly FileRef[] | undefined;
}

/** An installed model and the files it needs; a model that is not installed is no user of a file. */
export interface InventoryModel {
  readonly id: string;
  /** What `kept.by` names it by. */
  readonly label: string;
  readonly kind: DeletionKind;
  readonly files: readonly FileKey[];
  /** The model counts as a user of its files: for «Дифузія», its own weights are present (a model that only shares an encoder is none). */
  readonly installed: boolean;
  /** A file of it is queued or running on the download chain: it relies on the files already here, and nothing of it may be deleted now. */
  readonly downloading?: boolean | undefined;
  /** Where the inventory says which of its files are on the chain: those that lie on disk (a delete of another one of its files is not stopped); absent: the model is one file or the inventory does not say. */
  readonly downloadingFiles?: readonly FileKey[] | undefined;
  /** The model is a file the user placed himself: it is never deleted as a model (its file is his; a file of its family's roles goes by its own row). */
  readonly local?: true | undefined;
}

/** What the server knows at the call. */
export interface DeletionInventory {
  readonly files: readonly InventoryFile[];
  readonly models: readonly InventoryModel[];
  /** Files a queued or running job loads. */
  readonly busy: ReadonlySet<FileKey>;
  /** Files the helper's active LLM runs on. */
  readonly active: ReadonlySet<FileKey>;
  /** The folders (under a root, `/` between segments) a queued or running download writes into; a prune of empty folders leaves them. */
  readonly writing: readonly string[];
}

/**
 * What to delete: a whole model, or one file of a model's row (`force` removes it although other models need it). `his` is his
 * explicit act: the not-ours files of a hand-placed model, or the one file he names, go too, as his, to the Recycle Bin.
 */
export type DeletionTarget =
  | { readonly model: string; readonly his?: boolean }
  | {
      readonly file: FileKey;
      readonly model: string;
      readonly force?: boolean;
      /** His explicit act: a `not-ours` file (placed by hand) goes too, as his, to the Recycle Bin. */
      readonly his?: boolean;
    };

/** A file that stayed, who needs it and why. */
export interface KeptEntry {
  readonly file: InventoryFile;
  readonly by: readonly string[];
  readonly why: 'shared' | Exclude<Ownership, 'ours'>;
}

/** What the delete comes to. */
export interface DeletionPlan {
  readonly remove: readonly InventoryFile[];
  readonly keep: readonly KeptEntry[];
  /** After a forced delete: the models that lose a file. */
  readonly broken: readonly string[];
  /** Set when a file that would go is needed by a job (`busy`) or by the helper's model (`active-llm`), or when the model itself has a file on the download chain (`downloading`); nothing may be removed then. */
  readonly refused?: 'busy' | 'active-llm' | 'downloading';
}

/** The labels of the installed models other than `except` that need `key`. */
const usersOf = (inventory: DeletionInventory, key: FileKey, except: string): string[] =>
  inventory.models
    .filter((model) => model.installed && model.id !== except && model.files.includes(key))
    .map((model) => model.label);

/**
 * Whether the installed model `id` is one he placed by hand: a local model, or one whose every file on disk is not the studio's
 * (no download of ours stands in it). Only such a model is deleted whole on his act.
 */
export function isHandPlaced(inventory: DeletionInventory, id: string): boolean {
  const model = inventory.models.find((one) => one.id === id);
  if (model === undefined) {
    return false;
  }
  const owned = new Map(inventory.files.map((file) => [file.key, file.ownership]));
  const present = model.files.filter((key) => owned.has(key));
  return (
    model.local === true ||
    (present.length > 0 && present.every((key) => owned.get(key) === 'not-ours'))
  );
}

/** The files a target names, once each, in the order given. */
const wantedKeys = (inventory: DeletionInventory, target: DeletionTarget): FileKey[] => {
  const keys =
    'file' in target
      ? [target.file]
      : (inventory.models.find((model) => model.id === target.model)?.files ?? []);
  return [...new Set(keys)];
};

/** What happens to one wanted file: it stays (with who needs it, if shared), or goes (with the models it breaks, when forced). */
type Verdict = { keep: KeptEntry } | { remove: InventoryFile; breaks: string[] };

/**
 * Judges one file: not the studio's stays, unless it is his own act on a file he placed (`his`); shared (`users`) stays unless forced;
 * the rest goes, breaking `needing` when forced.
 */
function judge(
  file: InventoryFile,
  users: readonly string[],
  needing: readonly string[],
  asked: { force: boolean; his: boolean },
): Verdict {
  const { force, his } = asked;
  if (file.ownership !== 'ours' && !(his && file.ownership === 'not-ours')) {
    return { keep: { file, by: [], why: file.ownership } };
  }
  if (users.length > 0 && !force) {
    return { keep: { file, by: users, why: 'shared' } };
  }
  return { remove: file, breaks: force ? [...needing] : [] };
}

/**
 * Whether a file on the chain stops this delete: a whole model's delete is stopped by any file of it on the chain; one file's delete, where the inventory names the model's
 * files on the chain (`downloadingFiles`), only by its own being among them.
 */
function stoppedByChain(
  one: InventoryModel,
  remove: readonly InventoryFile[],
  wholeModel: boolean,
): boolean {
  if (one.downloading !== true) {
    return false;
  }
  const own = one.downloadingFiles;
  return wholeModel || own === undefined || remove.some((file) => own.includes(file.key));
}

/** Why the delete may not run, if it may not: a file of the model is on the chain, the helper runs on a file that would go, or a job needs one. */
function refusalOf(
  model: string,
  remove: readonly InventoryFile[],
  inventory: DeletionInventory,
  wholeModel: boolean,
): DeletionPlan['refused'] {
  if (inventory.models.some((one) => one.id === model && stoppedByChain(one, remove, wholeModel))) {
    return 'downloading';
  }
  if (remove.some((file) => inventory.active.has(file.key))) {
    return 'active-llm';
  }
  return remove.some((file) => inventory.busy.has(file.key)) ? 'busy' : undefined;
}

/**
 * Plans a delete. For a model: each of its files goes unless another installed model needs it (`shared`), it lies in a root the
 * studio only reads, or it is not provably the studio's. For one file: it goes unless an installed model other than the one
 * whose row it is needs it (that model may lose its own file; a row that is not installed, as FLUX dev beside schnell, may not);
 * `force` removes it anyway and names the models it breaks. A model with a file on the download chain counts as installed (the files it relies on stay) and
 * may not be deleted itself (`downloading`). Refuses when a file that would go is busy or the helper's active
 * model's.
 */
export function planDeletion(target: DeletionTarget, inventory: DeletionInventory): DeletionPlan {
  const byKey = new Map(inventory.files.map((file) => [file.key, file]));
  const force = 'file' in target && target.force === true;
  // his act on a whole model reaches its not-ours files only when the model is a hand-placed one
  const his = target.his === true && ('file' in target || isHandPlaced(inventory, target.model));
  const whole =
    !('file' in target) &&
    !his &&
    inventory.models.find((one) => one.id === target.model)?.local === true;
  const verdicts = wantedKeys(inventory, target).flatMap((key) => {
    const file = byKey.get(key);
    if (file === undefined) {
      return [];
    }
    return whole
      ? [{ keep: { file, by: [], why: 'not-ours' as const } }]
      : [
          judge(file, usersOf(inventory, key, target.model), usersOf(inventory, key, ''), {
            force,
            his,
          }),
        ];
  });
  const remove = verdicts.flatMap((verdict) => ('remove' in verdict ? [verdict.remove] : []));
  const refused = refusalOf(target.model, remove, inventory, !('file' in target));
  return {
    remove,
    keep: verdicts.flatMap((verdict) => ('keep' in verdict ? [verdict.keep] : [])),
    broken: [
      ...new Set(verdicts.flatMap((verdict) => ('breaks' in verdict ? verdict.breaks : []))),
    ],
    ...(refused && { refused }),
  };
}
