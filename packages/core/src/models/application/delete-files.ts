import { AppError, UNDO_WINDOW_MS } from '@onart/contracts';

import { makeSerialLane } from '../../processes/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { fileKey, isHandPlaced, planDeletion } from '../domain/deletion.ts';
import { makeMovedChoices } from './delete-choices.ts';

import type { ChoiceMove } from './delete-choices.ts';
import type { HeldFile, HoldingFolder, HoldRecord, Recycler } from './deletion-ports.ts';
import type {
  DeletionInventory,
  DeletionKind,
  DeletionPlan,
  DeletionTarget,
  InventoryFile,
} from '../domain/deletion.ts';
import type { Timers } from '../../system/index.ts';
import type { Deleted, HoldId, ModelDeleteFileInput, Undone } from '@onart/contracts';

/** What a delete or an undo changed: the server tells every open view. */
export interface DeletionChange {
  readonly files: readonly HeldFile[];
}

/** What {@link makeDeleteFiles} is built from. */
export interface DeleteFilesDeps {
  /** The inventory of one kind of model at this moment: the files on disk, the installed models, what jobs and the helper need. */
  inventory: (kind: DeletionKind) => Promise<DeletionInventory>;
  holding: HoldingFolder;
  /** The Recycle Bin a file he placed by hand ends in. */
  recycler: Recycler;
  /** Removes what grew from files that are gone for good: rows, caches, pictures, a variant choice. */
  cleanup: (files: readonly HeldFile[]) => Promise<void>;
  /** The saved profiles that name any of these LoRA catalog names. */
  profilesNaming: (loraNames: readonly string[]) => string[];
  /** Called after files were held or brought back. */
  changed: (change: DeletionChange) => void;
  timers: Timers;
  /** Told about a purge or a cleanup that failed (the hold stays and the next start tries again). */
  onError: (error: unknown, what: string) => void;
  /** The undo window; {@link UNDO_WINDOW_MS}. */
  windowMs?: number;
  /**
   * Frees the files a delete is about to take from what runs on them (an idle helper server is ended); a `CONFLICT` (a call runs on one)
   * refuses the delete as `busy`, holding nothing. Absent: nothing runs on a file of this studio's catalogs.
   */
  release?: (files: readonly InventoryFile[]) => Promise<void>;
  /** The choices that name a file a delete is about to take, to move off it; undefined when none does. */
  choices?: (files: readonly InventoryFile[]) => Promise<ChoiceMove | undefined>;
}

/** The file a newer revision made room by: moved to the holding folder, with the hash its records go by. */
export interface Replaced {
  readonly holdId: HoldId;
  /** The old file's sha256, when it was known: its origin row ends with the swap. */
  readonly sha256?: string | undefined;
}

/** The deletes, their undo and the purge. */
export interface DeleteFiles {
  /**
   * Deletes a model's files, but those another installed model needs or that are not the studio's. A model he placed by hand
   * (`byLead`: his own window or phone) goes whole, its files by the same rule as {@link DeleteFiles.deleteFile}'s hand-placed file,
   * `forGood` included. A choice that names a file it takes moves off it in the same act (`choices`), and its undo puts it back.
   * @throws {AppError} `NOT_FOUND`; `FORBIDDEN` for a hand-placed model asked for by anyone else; `CONFLICT` `busy` | `downloading` | `nothing-to-delete` | `in-use` | `recycle-too-big` | `recycle-off`.
   */
  deleteModel(
    kind: DeletionKind,
    id: string,
    byLead?: boolean,
    forGood?: boolean,
  ): Promise<Deleted>;
  /**
   * Deletes one file of `model`'s row; `force` also removes a file another installed model needs. Same refusals as `deleteModel`.
   * A file he placed by hand (not the studio's, in a root it writes) goes only on his explicit act (`byLead`: his window on this PC): it is
   * held for the undo window, then moved home and sent to the Recycle Bin, and a file the bin cannot hold is refused before anything moves.
   * With `forGood` (his answer to the ask that refusal leads to) such a file is held the same way and deleted for good at the window's
   * end, while the bin still cannot hold it; a file the bin can hold goes to the bin whatever `forGood` says.
   * @throws {AppError} `FORBIDDEN` when such a file is asked for by anyone else (an agent, another device), `forGood` or not; `CONFLICT` `recycle-too-big` | `recycle-off`.
   */
  deleteFile(kind: DeletionKind, input: ModelDeleteFileInput, byLead?: boolean): Promise<Deleted>;
  /**
   * Deletes the one file whose list name is `name` (an «LLM» projector, which is no model of its own): planned as a file of the model of
   * that name, so every installed model that pairs it is a user — it stays `shared` without `force`, and goes with `force`, the models
   * that lose it named in `broken`. Same refusals as `deleteModel`; `NOT_FOUND` when no file has the name, or for `llm` when the file is no
   * projector (a quant goes by `deleteModel` with its projector; a split part alone would break its model unnamed). A projector he
   * placed by hand goes only on his act (`byLead`), as in {@link DeleteFiles.deleteFile}.
   */
  deleteFileNamed(
    kind: DeletionKind,
    input: { name: string; force?: boolean; forGood?: boolean },
    byLead?: boolean,
  ): Promise<Deleted>;
  /**
   * Whether the installed file `name` (an «LLM» id, a «LoRA» catalog name) may make room for a newer revision of itself: it is a
   * download the studio can prove is its own (an origin names it, it lies in the download root), no other installed model needs it,
   * and no job loads it. The queued download that is the revision itself does not count against it.
   * @throws {AppError} `NOT_FOUND`; `CONFLICT` `outdated` (not provably the studio's, or another model needs it) | `busy`.
   */
  checkReplace(kind: DeletionKind, name: string): Promise<void>;
  /**
   * Moves that file to the holding folder (the delete's own hold, with its undo window) so the newer revision can take its path.
   * Same refusals as {@link DeleteFiles.checkReplace}. The caller brings the hold back with `undo` if the revision cannot land.
   */
  makeRoom(kind: DeletionKind, name: string): Promise<Replaced>;
  /** Brings a hold back. @throws {AppError} `NOT_FOUND` after the window; `CONFLICT` `occupied`. */
  undo(holdId: HoldId): Promise<Undone>;
  /** At the studio's start: deletes the holds a stopped studio left and cleans after them. */
  boot(): Promise<void>;
  /** Studio shutdown: ends the purge timers; the holds are purged at the next start. */
  stop(): void;
}

const heldOf = (file: InventoryFile, forGood: boolean): HeldFile => ({
  root: file.root,
  path: file.path,
  name: file.name,
  bytes: file.bytes,
  sha256: file.sha256,
  kind: file.kind,
  refs: file.refs,
  // only his own act removes a file that is not the studio's (`planDeletion`), so such a file in a plan is his
  ...(file.ownership === 'not-ours' && { his: true }),
  ...(forGood && { forGood: true }),
});

/** The files of a hold he confirmed «for good» (the bin could not hold them). */
const confirmedIn = (files: readonly HeldFile[]): HeldFile[] =>
  files.filter((file) => file.forGood === true);

/** The path of a held file on disk as the recycler takes it (the infra normalises the slashes). */
const absoluteOf = (file: Pick<HeldFile, 'root' | 'path'>): string =>
  `${file.root.replace(/[\\/]+$/, '')}/${file.path}`;

/** What the Recycle Bin's refusals say in the error's message (the UI words each from its reason). */
const RECYCLE_WORDS = {
  'too-big': ['recycle-too-big', 'The file is bigger than the Recycle Bin of its drive'],
  off: ['recycle-off', 'The Recycle Bin is switched off for the drive of the file'],
} as const;

/**
 * Asks the drive's Recycle Bin whether it can hold a file: answers false when it can. A file it cannot hold is refused, unless he
 * confirmed `forGood`: then it answers true, and the file is to be deleted for good.
 * @throws {AppError} `CONFLICT` `recycle-too-big` | `recycle-off` (details: `files`, `bytes`).
 */
async function checkRecycle(
  recycler: Recycler,
  file: Pick<HeldFile, 'root' | 'path' | 'name' | 'bytes'>,
  forGood = false,
): Promise<boolean> {
  const verdict = await recycler.check(absoluteOf(file), file.bytes);
  if (verdict === 'ok') {
    return false;
  }
  if (forGood) {
    return true;
  }
  const [reason, words] = RECYCLE_WORDS[verdict];
  throw conflictRefusal(reason, words, { files: [file.name], bytes: file.bytes });
}

const shown = (file: { name: string; bytes: number }): { name: string; bytes: number } => ({
  name: file.name,
  bytes: file.bytes,
});

/** What a refusal says in the error's message (the UI words it from the reason, never from this). */
const REFUSAL_WORDS: Record<NonNullable<DeletionPlan['refused']>, string> = {
  // an agent reads this too, and the queue it sees may be shorter than the studio's: it says nothing of a job
  busy: 'The studio is using a file of it: try again later',
  downloading: 'A file of it is queued or downloading: stop the download first',
};

/** Refuses a plan that may not run, with what the UI words the refusal from. */
const checkPlan = (plan: DeletionPlan): void => {
  const kept = plan.keep.map(({ file, by, why }) => ({ name: file.name, by, why }));
  if (plan.refused !== undefined) {
    throw conflictRefusal(plan.refused, REFUSAL_WORDS[plan.refused], {
      files: plan.remove.map((file) => file.name),
    });
  }
  if (plan.remove.length === 0) {
    throw conflictRefusal('nothing-to-delete', 'No file of it is the studio’s to delete', { kept });
  }
};

/** Frees the files a delete takes from what runs on them; its `CONFLICT` (a call runs on one) is the delete's `busy`. */
async function release(deps: DeleteFilesDeps, files: readonly InventoryFile[]): Promise<void> {
  try {
    await deps.release?.(files);
  } catch (error) {
    if (error instanceof AppError && error.code === 'CONFLICT') {
      throw conflictRefusal('busy', REFUSAL_WORDS.busy, { files: files.map((file) => file.name) });
    }
    throw error;
  }
}

/** The plan to move one installed file aside for its newer revision, over the inventory as it stands. */
async function planReplace(
  deps: DeleteFilesDeps,
  kind: DeletionKind,
  name: string,
): Promise<{ inventory: DeletionInventory; file: InventoryFile }> {
  const inventory = await deps.inventory(kind);
  const file = inventory.files.find((one) => one.name === name);
  if (file === undefined) {
    throw new AppError('NOT_FOUND', `No model file ${name}`, { details: { name } });
  }
  // the file queued under this very name is the revision coming: it does not make its model «downloading»
  const settled = {
    ...inventory,
    models: inventory.models.map((model) => ({ ...model, downloading: false })),
  };
  const plan = planDeletion({ file: file.key, model: name }, settled);
  if (plan.refused !== undefined) {
    throw conflictRefusal(plan.refused, REFUSAL_WORDS[plan.refused], { files: [name] });
  }
  if (plan.remove.length === 0) {
    throw conflictRefusal('outdated', `${name} is not a download of the studio's to replace`, {
      files: [name],
    });
  }
  return { inventory, file };
}

/** What {@link makeDeleteFiles} gives the swap of a newer revision: the files are held as a delete holds them. */
type Hold = (
  inventory: DeletionInventory,
  files: readonly InventoryFile[],
  forGood?: ReadonlySet<string>,
) => Promise<HoldRecord>;

/** The checks and the move aside that make room for a newer revision of an installed file. */
const makeReplacing = (
  deps: DeleteFilesDeps,
  hold: Hold,
): Pick<DeleteFiles, 'checkReplace' | 'makeRoom'> => ({
  checkReplace: async (kind, name) => {
    await planReplace(deps, kind, name);
  },
  makeRoom: async (kind, name) => {
    const { inventory, file } = await planReplace(deps, kind, name);
    // the helper's server may run on the old revision: it is ended first, or the move refused `busy` while a call runs on it
    await release(deps, [file]);
    return { holdId: (await hold(inventory, [file])).id, sha256: file.sha256 };
  },
});

/** What ends a hold: the undo window's timers and the purge that runs when one ends. */
interface Purging {
  /**
   * Starts the undo window of hold `id`: when it ends the files are deleted for good, and the files of his go to the Recycle Bin,
   * but for the `confirmed` ones (he said «for good» and the bin could not hold them), which are deleted while it still cannot.
   */
  arm: (id: HoldId, confirmed?: readonly HeldFile[]) => void;
  /** Ends the window of hold `id` without a purge; answers its confirmed files, so a refused undo arms it again with them. */
  disarm: (id: HoldId) => readonly HeldFile[];
  /** Cleans after the files of a purged hold. */
  finish: (record: HoldRecord | undefined) => Promise<void>;
  /** Ends every window. */
  stop: () => void;
}

/** Builds the purging; `ended` hears each hold whose window ran out (its moved choice is no longer the undo's). */
const makePurging = (deps: DeleteFilesDeps, ended: (id: HoldId) => void): Purging => {
  /** Each open window: how to end it, and the files of it he confirmed for good. */
  const purges = new Map<string, { cancel: () => void; confirmed: readonly HeldFile[] }>();

  const clean = async (files: readonly HeldFile[]): Promise<void> => {
    if (files.length === 0) {
      return;
    }
    try {
      await deps.cleanup(files);
    } catch (error) {
      deps.onError(error, 'clean after a deleted file');
    }
  };

  const finish = (record: HoldRecord | undefined): Promise<void> => clean(record?.files ?? []);

  /**
   * Sends the files of his, already moved home, to the Recycle Bin: the bin is asked again (a file it cannot hold, or one that is open
   * elsewhere, stays where it is, is logged and shown to the views again), and what went is cleaned after like any deleted file.
   */
  const recycle = async (files: readonly HeldFile[]): Promise<void> => {
    const gone: HeldFile[] = [];
    for (const file of files) {
      try {
        await checkRecycle(deps.recycler, file);
        await deps.recycler.recycle(absoluteOf(file));
        gone.push(file);
      } catch (error) {
        deps.onError(error, 'recycle a file of his: it stays where it was');
      }
    }
    const stayed = files.filter((file) => !gone.includes(file));
    if (stayed.length > 0) {
      deps.changed({ files: stayed });
    }
    await clean(gone);
  };

  /** The confirmed files the bin still cannot hold: the only files of his that are deleted for good, never one it can hold. */
  const stillRefused = async (confirmed: readonly HeldFile[]): Promise<HeldFile[]> => {
    const refused: HeldFile[] = [];
    for (const file of confirmed) {
      if ((await deps.recycler.check(absoluteOf(file), file.bytes)) !== 'ok') {
        refused.push(file);
      }
    }
    return refused;
  };

  const purge = async (id: HoldId): Promise<void> => {
    const confirmed = purges.get(id)?.confirmed ?? [];
    purges.delete(id);
    ended(id);
    try {
      const deleting = confirmed.length === 0 ? [] : await stillRefused(confirmed);
      // his files first move home, and the hold is over before the bin is asked: an undo that comes now finds no hold
      const home = await deps.holding.release(id, deleting);
      await finish(await deps.holding.purge(id, deleting));
      await recycle(home);
    } catch (error) {
      deps.onError(error, 'purge a hold');
    }
  };

  return {
    arm: (id, confirmed = []) => {
      purges.set(id, {
        cancel: deps.timers.after(deps.windowMs ?? UNDO_WINDOW_MS, () => {
          void purge(id);
        }),
        confirmed,
      });
    },
    disarm: (id) => {
      const open = purges.get(id);
      open?.cancel();
      purges.delete(id);
      return open?.confirmed ?? [];
    },
    finish,
    stop: () => {
      for (const { cancel } of purges.values()) {
        cancel();
      }
      purges.clear();
    },
  };
};

/** Plans and runs one delete over an inventory. */
type Run = (
  inventory: DeletionInventory,
  target: DeletionTarget,
  forGood?: boolean,
) => Promise<Deleted>;

/** The refusal of a delete of something he placed by hand, asked for by anyone but him. */
const handPlacedRefusal = (details: Record<string, string>): AppError =>
  new AppError(
    'FORBIDDEN',
    'A file placed by hand is deleted only by its owner, never by an agent',
    { details },
  );

/** {@link DeleteFiles.deleteFile}: the file must exist, and one placed by hand is asked for by `byLead` only. */
async function deleteOneFile(
  { deps, run }: { deps: DeleteFilesDeps; run: Run },
  kind: DeletionKind,
  { model, root, path, force, forGood }: ModelDeleteFileInput,
  byLead: boolean,
): Promise<Deleted> {
  const inventory = await deps.inventory(kind);
  const key = fileKey(root, path);
  const file = inventory.files.find((one) => one.key === key);
  if (file === undefined) {
    throw new AppError('NOT_FOUND', `No model file ${path} in ${root}`, {
      details: { root, path },
    });
  }
  if (file.ownership === 'not-ours' && !byLead) {
    throw handPlacedRefusal({ root, path });
  }
  return run(
    inventory,
    { file: key, model, his: true, ...(force === undefined ? {} : { force }) },
    forGood === true,
  );
}

/** {@link DeleteFiles.deleteModel}: the model must be installed, and a hand-placed one is asked for by `byLead` only. */
async function deleteWholeModel(
  { deps, run }: { deps: DeleteFilesDeps; run: Run },
  kind: DeletionKind,
  id: string,
  { byLead, forGood }: { byLead: boolean; forGood: boolean },
): Promise<Deleted> {
  const inventory = await deps.inventory(kind);
  if (!inventory.models.some((model) => model.id === id)) {
    throw new AppError('NOT_FOUND', `No installed model ${id}`, { details: { id } });
  }
  if (!byLead && isHandPlaced(inventory, id)) {
    throw handPlacedRefusal({ id });
  }
  return run(inventory, { model: id, his: byLead }, forGood);
}

/** {@link DeleteFiles.deleteFileNamed}: the file of that list name, as a file of the model of that name. */
async function deleteNamedFile(
  { deps, run }: { deps: DeleteFilesDeps; run: Run },
  kind: DeletionKind,
  { name, force, forGood }: { name: string; force?: boolean; forGood?: boolean },
  byLead: boolean,
): Promise<Deleted> {
  const inventory = await deps.inventory(kind);
  const file = inventory.files.find(
    (one) => one.name === name && (kind !== 'llm' || one.projector === true),
  );
  if (file === undefined) {
    throw new AppError('NOT_FOUND', `No model file ${name}`, { details: { name } });
  }
  if (file.ownership === 'not-ours' && !byLead) {
    throw handPlacedRefusal({ name });
  }
  return run(
    inventory,
    { file: file.key, model: name, his: byLead, ...(force === undefined ? {} : { force }) },
    forGood === true,
  );
}

/** Builds the deletes over the inventory, the holding folder and the cleanup. */
export function makeDeleteFiles(deps: DeleteFilesDeps): DeleteFiles {
  const choices = makeMovedChoices(deps.onError);
  /** The deletes' and the undos' acts on the files and the choices that name them, one at a time. */
  const acts = makeSerialLane();
  const { arm, disarm, finish, stop } = makePurging(deps, choices.forget);

  /** Moves the files to the holding folder, starts the undo window and tells the views. */
  const hold: Hold = async (inventory, files, forGood = new Set()) => {
    const record = await deps.holding.hold(
      files.map((file) => heldOf(file, forGood.has(file.key))),
      inventory.writing,
    );
    arm(record.id, confirmedIn(record.files));
    deps.changed({ files: record.files });
    return record;
  };

  const run: Run = async (inventory, target, forGood = false) => {
    const plan = planDeletion(target, inventory);
    checkPlan(plan);
    // a file the bin cannot hold is refused before anything moves, unless he confirmed it: that one is held to be deleted for good
    const confirmed = new Set<string>();
    for (const file of plan.remove.filter((one) => one.ownership === 'not-ours')) {
      if (await checkRecycle(deps.recycler, file, forGood)) {
        confirmed.add(file.key);
      }
    }
    // one act at a time: a choice is read after the act before moved or put back its own, so two deletes never leave it on a gone file
    const { held: record, moved } = await acts.run(async () => {
      await release(deps, plan.remove);
      const move = await deps.choices?.(plan.remove);
      const held = await hold(inventory, plan.remove, confirmed);
      return { held, moved: await choices.move(held.id, move) };
    });
    const loras = plan.remove.filter((file) => file.kind === 'lora').map((file) => file.name);
    return {
      holdId: record.id,
      ...(moved ? {} : { choiceStuck: true as const }),
      removed: plan.remove.map(shown),
      kept: plan.keep.map(({ file, by, why }) => ({ name: file.name, by: [...by], why })),
      profiles: loras.length === 0 ? [] : deps.profilesNaming(loras),
      freedBytes: plan.remove.reduce((sum, file) => sum + file.bytes, 0),
      broken: [...plan.broken],
    };
  };

  return {
    ...makeReplacing(deps, hold),
    deleteModel: (kind, id, byLead = false, forGood = false) =>
      deleteWholeModel({ deps, run }, kind, id, { byLead, forGood }),
    deleteFile: (kind, input, byLead = false) => deleteOneFile({ deps, run }, kind, input, byLead),
    deleteFileNamed: (kind, input, byLead = false) =>
      deleteNamedFile({ deps, run }, kind, input, byLead),
    undo: (holdId) =>
      acts.run(async () => {
        // the window ends first: a purge that fired while the files move back would delete them
        const confirmed = disarm(holdId);
        let files: readonly HeldFile[];
        try {
          files = await deps.holding.undo(holdId);
        } catch (error) {
          if (!(error instanceof AppError && error.code === 'NOT_FOUND')) {
            arm(holdId, confirmed); // the undo is all or none (`occupied`, `in-use`, a failed move): the hold is still whole
          }
          throw error;
        }
        const put = await choices.restore(holdId);
        deps.changed({ files });
        return { restored: files.map(shown), ...(put ? {} : { choiceStuck: true as const }) };
      }),
    boot: async () => {
      // the ids are taken before the first await: a delete made after the start has its own timer and is never purged here
      const left = deps.holding.heldIds();
      for (const record of await deps.holding.purgeHolds(left)) {
        await finish(record);
      }
    },
    stop,
  };
}
