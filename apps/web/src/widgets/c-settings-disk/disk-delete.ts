import { noteRevivedName } from '../../entities/project/index.ts';
import {
  deleteCall,
  deleteFileCall,
  recycleRefusal,
  removeBuildCall,
  tellChoiceNotBack,
  undoCall,
} from '../../features/model-delete/index.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { Deleted, FrameId, ProjectId, StorageFree, StorageItem } from '@onart/contracts';

/** What brings a delete back, and does it again (a redo): a hold of the studio's holding folder, or a collection in the gallery's trash. */
export interface Back {
  /** The delete rests on a hold that ends after the undo window; a collection in the trash has no end. */
  holds: boolean;
  undo: () => Promise<void>;
  /** Deletes the same thing once more (the history row's redo); the new hold or frames are kept for the next undo. */
  redo: () => Promise<void>;
}

/** What one row's delete did: the bytes it freed, the models it broke, his files left in a build, and the way back (none for an engine build). */
export interface Went {
  bytes: number;
  broken: readonly string[];
  kept: number;
  /** A collection went to the gallery's trash: its space frees when the trash is emptied. */
  project: boolean;
  back: Back | null;
}

/** What a row's delete calls: the studio, the question of his file the Recycle Bin cannot hold, and what a collection's undo needs. */
export interface DiskDeleteDeps {
  client: StudioClient;
  /** Asks whether the file the Recycle Bin cannot hold goes for good; true only on his «Видалити». */
  askForGood: (file: { name: string; bytes: number | null }) => Promise<boolean>;
  /** Brings trashed frames back to their own collection. */
  bringBack: (ids: readonly FrameId[]) => Promise<void>;
  /** Reads the collections' lists again after one went or came back. */
  refreshProjects: () => Promise<void>;
  /** Moves the gallery off a collection about to go when it is the open one (the projects panel's own step). */
  leave: (projectId: ProjectId) => void;
}

type Send = (forGood: boolean) => Promise<Deleted>;

/** The delete of a catalog that holds the files for the undo window; a file the Recycle Bin cannot hold is asked once and goes again for good. Null: he said no. */
async function held(
  deps: DiskDeleteDeps,
  kind: Parameters<typeof undoCall>[1],
  item: StorageItem,
  send: Send,
): Promise<Went | null> {
  let forGood = false;
  let first: Deleted;
  try {
    first = await send(false);
  } catch (error) {
    const refused = recycleRefusal(error, item.label);
    if (refused === null) {
      throw error;
    }
    if (!(await deps.askForGood(refused))) {
      return null;
    }
    forGood = true;
    first = await send(true);
  }
  let holdId = first.holdId;
  return {
    bytes: first.freedBytes,
    broken: first.broken,
    kept: 0,
    project: false,
    back: {
      holds: true,
      undo: async () => {
        const back = await undoCall(deps.client, kind, holdId);
        if (back.choiceStuck === true) tellChoiceNotBack();
      },
      redo: async () => {
        holdId = (await send(forGood)).holdId;
      },
    },
  };
}

/** A collection to the gallery's trash (never for good): its undo brings the collection and then its frames back, and never asks for the collection twice. */
async function trashed(
  deps: DiskDeleteDeps,
  item: StorageItem,
  free: Extract<StorageFree, { via: 'project' }>,
): Promise<Went> {
  const { client } = deps;
  deps.leave(free.projectId);
  let frames: readonly FrameId[] =
    (await client.projects.delete({ id: free.projectId })).trashed ?? [];
  let revived = false;
  await deps.refreshProjects();
  return {
    bytes: 0,
    broken: [],
    kept: 0,
    project: true,
    back: {
      holds: false,
      undo: async () => {
        try {
          if (!revived) {
            noteRevivedName(item.label, await client.projects.undelete({ id: free.projectId }));
            revived = true;
          }
          await deps.bringBack(frames);
        } finally {
          await deps.refreshProjects();
        }
      },
      redo: async () => {
        deps.leave(free.projectId);
        frames = (await client.projects.delete({ id: free.projectId })).trashed ?? [];
        revived = false;
        await deps.refreshProjects();
      },
    },
  };
}

type CatalogVia = 'llm' | 'llm-file' | 'lora' | 'helper';
type CatalogFree = Extract<StorageFree, { via: CatalogVia }>;

/** How a row of a held catalog is deleted, by its `free.via`: the catalog's kind and whether it is a projector (vision) file. */
const CATALOG_WAY: Record<CatalogVia, { kind: Parameters<typeof undoCall>[1]; vision: boolean }> = {
  llm: { kind: 'llm', vision: false },
  'llm-file': { kind: 'llm', vision: true },
  lora: { kind: 'lora', vision: false },
  helper: { kind: 'helper', vision: false },
};

/** The id a catalog row is deleted by: a LoRA by its file name, every other by its id. */
const catalogIdOf = (free: CatalogFree): string => (free.via === 'lora' ? free.name : free.id);

/**
 * Deletes one row of «Дисковий простір» the way its owner deletes it (the row's `free`): a model file, a language model, a LoRA or a helper model through its catalog's delete (held, so
 * «Скасувати» brings it back), a collection to the gallery's trash (never purged here), an engine build through `storage.removeBuild` (no way back). Resolves null when he refused the
 * ask of a file the Recycle Bin cannot hold; a refusal of the studio is thrown.
 */
export function removeRow(deps: DiskDeleteDeps, item: StorageItem): Promise<Went | null> {
  const { client } = deps;
  const free = item.free;
  switch (free?.via) {
    case 'model-file':
      return held(deps, 'model', item, (forGood) => deleteFileCall(client, free, { forGood }));
    case 'llm':
    case 'llm-file':
    case 'lora':
    case 'helper': {
      const way = CATALOG_WAY[free.via];
      const id = catalogIdOf(free);
      return held(deps, way.kind, item, (forGood) =>
        deleteCall(client, way.kind, id, { vision: way.vision, forGood }),
      );
    }
    case 'project':
      return trashed(deps, item, free);
    case 'engine-build':
    case 'engine-cache':
      return removeBuildCall(client, free).then((done) => ({
        bytes: done.freedBytes,
        broken: [],
        kept: done.kept.files,
        project: false,
        back: null,
      }));
    case undefined:
      return Promise.resolve(null);
  }
}
