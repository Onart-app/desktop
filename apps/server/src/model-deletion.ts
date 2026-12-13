import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { fileKey, makeDeleteFiles } from '@onart/core';
import { makeHoldingFolder, systemTimers } from '@onart/infra';

import { makeCleanup } from './deletion-cleanup.ts';
import { buildInventory, slashed } from './deletion-inventory.ts';
import { quantMove, releaseQuant } from './llm-quant-move.ts';
import { downloadRoot } from './model-roots.ts';

import type { CleanupContext } from './deletion-cleanup.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type { ModelFilesRoutes } from './model-files.ts';
import type { Stores } from './stores.ts';
import type {
  Deleted,
  LlmDeleteFileInput,
  HelperDeleteInput,
  LlmDeleteInput,
  LoraDeleteInput,
  ModelDeleteFileInput,
  ModelDeleteInput,
  ModelRevealFileInput,
  Undone,
  UndoDeleteInput,
} from '@onart/contracts';
import type { DeletionInventory, EventBus, HeldFile, HubSwap, Recycler, Timers } from '@onart/core';

/**
 * What a test replaces: the undo window and its timers (the real ones otherwise), and the Recycle Bin a file he placed by hand ends
 * in. Only `main.ts` brings the real bin; a studio without one refuses such a file as `recycle-off` before anything moves.
 */
export interface DeletionOverrides {
  timers?: Timers;
  windowMs?: number;
  recycler?: Recycler;
}

/** The recycler of a studio that was given none: it has no bin, so it holds nothing. */
const NO_RECYCLER: Recycler = {
  check: () => Promise.resolve('off'),
  recycle: () =>
    Promise.reject(new AppError('INTERNAL', 'This studio has no Recycle Bin to send a file to')),
};

/** What {@link buildModelDeletion} is built from. */
export interface ModelDeletionContext extends CleanupContext {
  /** The «LLM» catalog, and the runtime whose server a delete ends and whose installed models a moved choice is judged over. */
  llm: CleanupContext['llm'] & Pick<WiredLlm, 'runtime'>;
  bus: EventBus;
  stores: Pick<Stores, 'jobs' | 'profiles'>;
  modelFiles: Pick<
    ModelFilesRoutes,
    'inventory' | 'presence' | 'roots' | 'forgetHashes' | 'origins'
  >;
  overrides?: DeletionOverrides | undefined;
}

/** The `delete` and `undoDelete` of the three catalogs, and the purge's start and stop. */
export interface ModelDeletionRoutes {
  /**
   * Every delete takes `byLead`: the user's own window (this PC, or a device holding the right «Моделі») asks; a file or a model he placed
   * by hand goes for nobody else.
   */
  models: {
    delete: (input: ModelDeleteInput, byLead: boolean) => Promise<Deleted>;
    deleteFile: (input: ModelDeleteFileInput, byLead: boolean) => Promise<Deleted>;
    undoDelete: (input: UndoDeleteInput) => Promise<Undone>;
    /**
     * The absolute path of a model file of any catalog, found over the deletion inventory the way its catalog's delete names it.
     * @throws {AppError} `NOT_FOUND` for a file that is not on disk in the studio's models folder.
     */
    pathOf: (input: ModelRevealFileInput) => Promise<string>;
  };
  llm: {
    delete: (input: LlmDeleteInput, byLead: boolean) => Promise<Deleted>;
    deleteFile: (input: LlmDeleteFileInput, byLead: boolean) => Promise<Deleted>;
    undoDelete: (input: UndoDeleteInput) => Promise<Undone>;
  };
  loras: {
    delete: (input: LoraDeleteInput, byLead: boolean) => Promise<Deleted>;
    undoDelete: (input: UndoDeleteInput) => Promise<Undone>;
  };
  /**
   * What lets a newer revision of an installed «LLM» or «LoRA» file take its path: the check and the move aside are the delete's own
   * (the same proof of ownership, the holding folder and its undo).
   */
  swap: { llm: HubSwap; loras: HubSwap };
  helpers: {
    delete: (input: HelperDeleteInput, byLead: boolean) => Promise<Deleted>;
    undoDelete: (input: UndoDeleteInput) => Promise<Undone>;
  };
  /** At the studio's start: deletes the holds a stopped studio left and cleans after them; a failure is logged, never fatal. */
  boot: () => Promise<void>;
  /** Studio shutdown: ends the purge timers. */
  stop: () => void;
}

/** The roots the holding folder writes: the studio's own download root only. */
const writablePaths = (context: ModelDeletionContext): string[] => {
  const own = downloadRoot(context.config());
  return own === undefined ? [] : [own.path];
};

/** Tells every open view that files went or came back: the hubs' installed marks and the files view. */
function announce({ bus, adapters }: ModelDeletionContext, files: readonly HeldFile[]): void {
  const kinds = new Set(files.map((file) => file.kind));
  if (kinds.has('llm')) {
    bus.publish({ type: 'llm.hub', data: { what: 'installed' } });
  }
  if (kinds.has('lora')) {
    for (const { manifest } of adapters.list().filter((one) => one.manifest.loras !== undefined)) {
      bus.publish({ type: 'loras.hub', data: { model: manifest.id } });
    }
  }
  if (kinds.has('helper')) {
    bus.publish({ type: 'helpers.hub', data: { what: 'installed' } });
  }
  const models = new Set(
    files
      .filter((file) => file.kind === 'diffusion')
      .flatMap((file) => (file.refs ?? []).map((ref) => ref.model)),
  );
  if (kinds.has('diffusion')) {
    bus.publish({ type: 'models.files', data: { models: [...models] } });
  }
}

/** The saved profiles that name any of these LoRA catalog names. */
const profilesNaming = ({ stores }: ModelDeletionContext, names: readonly string[]): string[] => {
  const wanted = new Set(names.map(slashed));
  return stores.profiles
    .list()
    .filter((profile) => profile.values.loras?.some((lora) => wanted.has(slashed(lora.name))))
    .map((profile) => profile.name);
};

/**
 * The file a reveal names, among the inventory of its kind: by its model, root and path («Дифузія»), its installed id («LLM»), its catalog
 * name («LoRA») or its row's own file («Допоміжні»); the absolute path of it, or `NOT_FOUND`.
 */
async function revealedPath(
  context: ModelDeletionContext,
  input: ModelRevealFileInput,
): Promise<string> {
  const inventory = await buildInventory(context, input.kind);
  const found = fileNamed(inventory, input);
  if (found === undefined) {
    throw new AppError('NOT_FOUND', 'No such model file on disk', {
      details: { kind: input.kind },
    });
  }
  return join(found.root, found.path);
}

/** The file of the inventory that `input` names, as the delete of its kind names it. */
function fileNamed(
  inventory: DeletionInventory,
  input: ModelRevealFileInput,
): DeletionInventory['files'][number] | undefined {
  const { files } = inventory;
  switch (input.kind) {
    case 'diffusion':
      return files.find((one) => one.key === fileKey(input.root, input.path));
    case 'llm':
      return files.find((one) => one.name === input.id);
    case 'lora':
      return files.find((one) => one.name === input.name);
    case 'helper': {
      // the row's own file (`upscaler:4x.pth` → `4x.pth`), else the first file of a row that has several
      const keys = inventory.models.find((one) => one.id === input.id)?.files ?? [];
      const own = files.filter((one) => keys.includes(one.key));
      return own.find((one) => one.name === input.id.slice(input.id.indexOf(':') + 1)) ?? own[0];
    }
  }
}

/**
 * The deletes of downloaded model files: core's plan over an inventory built at each call
 * (`deletion-inventory.ts`), the holding folder under each writable model root with its 60 s undo, an «LLM» quant's server ended and
 * its model's choice moved in the same act (`llm-quant-move.ts`, put back by the undo), and — when a hold is purged —
 * the cleanup of what grew from the files (`deletion-cleanup.ts`).
 */
export function buildModelDeletion(context: ModelDeletionContext): ModelDeletionRoutes {
  const { overrides = {} } = context;
  const log = context.log.child({ module: 'delete' });
  const deletion = makeDeleteFiles({
    inventory: (kind) => buildInventory(context, kind),
    holding: makeHoldingFolder({ roots: () => writablePaths(context) }),
    recycler: overrides.recycler ?? NO_RECYCLER,
    cleanup: makeCleanup({ ...context, log }),
    profilesNaming: (names) => profilesNaming(context, names),
    changed: ({ files }) => {
      announce(context, files);
    },
    timers: overrides.timers ?? systemTimers,
    ...(overrides.windowMs === undefined ? {} : { windowMs: overrides.windowMs }),
    onError: (error, what) => {
      log.error({ err: error }, `cannot ${what}`);
    },
    release: (files) => releaseQuant(context.llm, files),
    choices: (files) => quantMove(context, files),
  });
  const swapOf = (kind: 'llm' | 'lora'): HubSwap => ({
    check: (name) => deletion.checkReplace(kind, name),
    hold: async (name) => {
      const held = await deletion.makeRoom(kind, name);
      return {
        sha256: held.sha256,
        undo: async () => {
          await deletion.undo(held.holdId);
        },
      };
    },
  });
  const undo = ({ holdId }: UndoDeleteInput): Promise<Undone> => deletion.undo(holdId);
  return {
    models: {
      delete: ({ id, forGood }, byLead) =>
        deletion.deleteModel('diffusion', id, byLead, forGood === true),
      deleteFile: (input, byLead) => deletion.deleteFile('diffusion', input, byLead),
      undoDelete: undo,
      pathOf: (input) => revealedPath(context, input),
    },
    llm: {
      delete: ({ id, forGood }, byLead) =>
        deletion.deleteModel('llm', id, byLead, forGood === true),
      deleteFile: ({ id, force, forGood }, byLead) =>
        deletion.deleteFileNamed(
          'llm',
          {
            name: id,
            ...(force === undefined ? {} : { force }),
            ...(forGood === undefined ? {} : { forGood }),
          },
          byLead,
        ),
      undoDelete: undo,
    },
    loras: {
      delete: ({ name, forGood }, byLead) =>
        deletion.deleteModel('lora', name, byLead, forGood === true),
      undoDelete: undo,
    },
    swap: { llm: swapOf('llm'), loras: swapOf('lora') },
    helpers: {
      delete: ({ id, forGood }, byLead) =>
        deletion.deleteModel('helper', id, byLead, forGood === true),
      undoDelete: undo,
    },
    boot: () =>
      deletion.boot().catch((error: unknown) => {
        log.error({ err: error }, 'cannot purge the holds of deleted files');
      }),
    stop: () => {
      deletion.stop();
    },
  };
}
