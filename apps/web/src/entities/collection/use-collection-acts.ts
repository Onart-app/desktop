import { MAX_FRAMES_PER_CALL } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  ActEnded,
  chunks,
  errorCode,
  errorReason,
  framesWord,
  recordAct,
  refusalToast,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { newCollectionName } from './collection-rows.ts';
import { useCollectionStore } from './collection-store.ts';

import type { Collection, CollectionId, FrameId, WorkspaceId } from '@onart/contracts';
import type { StudioClient } from '../../shared/api/index.ts';

const words = () => w().web.entities.collection;

/**
 * The toast of a refused collection call: a fact in a few words, never the studio's own text (`code`, `details.reason`). A taken name
 * and a collection that is gone only answer the press; any other failure says `fallback` and is marked.
 */
function collectionRefusalToast(error: unknown, fallback: string) {
  const line =
    errorReason(error) === 'name-taken'
      ? w().common.nameTaken
      : errorCode(error) === 'NOT_FOUND'
        ? words().gone
        : null;
  return refusalToast(line, fallback);
}

/** «Уже в «Персонажі»»: what a put says when every frame was in already (also for «Обране», which takes frames the same way). */
export const alreadyInText = (name: string): string => words().alreadyIn(name);

/** «Кадр додано до «Персонажі»», «3 кадри додано до «Персонажі»». */
const putText = (count: number, name: string): string => words().put(framesWord(count), name);

/** «Кадр прибрано з «Персонажі»». */
const takeText = (count: number, name: string): string => words().taken(framesWord(count), name);

/** The frames of a collection, active and in the trash (a trashed member stays one for its restore), for the undo of its delete. */
async function membersOf(client: StudioClient, id: CollectionId): Promise<FrameId[]> {
  const ids: FrameId[] = [];
  for (const trashed of [false, true]) {
    let cursor: string | undefined;
    do {
      const page = await client.frames.list({
        collection: id,
        trashed,
        limit: MAX_FRAMES_PER_CALL,
        ...(cursor === undefined ? {} : { cursor }),
      });
      ids.push(...page.items.map((frame) => frame.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
  }
  return ids;
}

/** `put` or `take` of `ids` in `id`, in calls of the most the studio takes; answers the frames that changed. A collection that is gone ends the row. */
async function send(
  client: StudioClient,
  kind: 'put' | 'take',
  id: CollectionId,
  ids: readonly FrameId[],
): Promise<FrameId[]> {
  const changed: FrameId[] = [];
  try {
    for (const part of chunks(ids)) {
      const done = await client.collections[kind]({ id, frameIds: part });
      changed.push(...done.changed);
    }
  } catch (error) {
    throw errorCode(error) === 'NOT_FOUND' ? new ActEnded() : error;
  }
  return changed;
}

/**
 * Puts (`put`) or takes out (`take`) `ids` of `collection`, and says so with a toast whose «Скасувати» does the opposite on just the frames
 * that changed (so a frame that was in already stays when a put is undone). Nothing changed: a plain toast saying why. A collection `made` by
 * this act goes with it: the undo also deletes it when it is still empty (one that has since received other frames stays), and the redo
 * makes it again (a new id) before the frames go in.
 */
async function move(
  client: StudioClient,
  collection: Collection,
  { kind, ids, made = false }: { kind: 'put' | 'take'; ids: readonly FrameId[]; made?: boolean },
): Promise<void> {
  let target = collection;
  let deleted = false;
  try {
    const changed = await send(client, kind, target.id, ids);
    if (changed.length === 0) {
      showToast({
        text: kind === 'put' ? alreadyInText(collection.name) : words().notIn(collection.name),
      });
      return;
    }
    const [text, back] = kind === 'put' ? [putText, 'take' as const] : [takeText, 'put' as const];
    showToast({
      text: text(changed.length, collection.name),
      frames: changed,
      undo: async () => {
        await send(client, back, target.id, changed);
        if (made && (await membersOf(client, target.id)).length === 0) {
          await client.collections.delete({ id: target.id });
          deleted = true;
        }
      },
      redo: async () => {
        if (deleted) {
          target = await client.collections.add({
            name: collection.name,
            workspaceId: collection.workspaceId,
          });
          deleted = false;
        }
        await send(client, kind, target.id, changed);
      },
    });
  } catch (error) {
    const failure = kind === 'put' ? words().putFailed : words().takeFailed;
    showToast(collectionRefusalToast(error, failure));
  }
}

/**
 * Deletes `collection` (its frames stay); the toast's «Скасувати» makes it again under the same name, puts back the frames it held, waits
 * for the list to hold it (`reload`) and tells `restored` (the view that was open on it opens the new one; its id is not the old one).
 */
async function remove(
  client: StudioClient,
  collection: Collection,
  reload: () => Promise<void>,
  restored: ((again: Collection) => void) | undefined,
): Promise<void> {
  let current: CollectionId = collection.id;
  try {
    const members = await membersOf(client, collection.id);
    await client.collections.delete({ id: collection.id });
    showToast({
      text: words().removed(collection.name),
      mark: 'collection',
      undo: async () => {
        const again = await client.collections.add({
          name: collection.name,
          workspaceId: collection.workspaceId,
        });
        current = again.id;
        await send(client, 'put', again.id, members);
        if (restored !== undefined) {
          await reload();
          restored(again);
        }
      },
      redo: async () => {
        await client.collections.delete({ id: current });
      },
    });
  } catch (error) {
    showToast(collectionRefusalToast(error, words().removeFailed));
  }
}

/**
 * The user's acts on collections, shared by the panel's foot and the gallery: every one shows a toast with «Скасувати»
 * (a row of the action history) or records a row alone, a failure is a short toast, and nothing refetches by hand: `collection.changed`
 * brings the lists. Call it in `setup`.

 * - `put(collection, ids)` / `take(collection, ids)`: a version acts on its card's main; an undo carries just the frames that changed.
 * - `create(ids, workspaceId, taken)`: saving to a collection nobody named makes «Нова добірка» (the first free name among `taken`) at
 *   once, puts the frames in and asks the foot to open the new name for typing (`useCollectionStore().ask`; not with `askName` false: the
 *   viewer's, whose foot is hidden).
 * - `rename(collection, name)`: `true` when stored, else a toast and `false` (the name field keeps the text).
 * - `remove(collection, restored?)`: deletes it at once with «Скасувати»; `restored` hears of the collection the undo makes again.
 */
export function useCollectionActs() {
  const { client, orpc } = useStudioApi();
  const store = useCollectionStore();
  const queryClient = useQueryClient();

  /** Makes the collection and puts `ids` in; the foot opens its name for typing. */
  async function create(
    ids: readonly FrameId[],
    workspaceId: WorkspaceId | null,
    taken: readonly string[],
    askName = true,
  ): Promise<void> {
    let made: Collection;
    try {
      made = await client.collections.add({
        name: newCollectionName(taken),
        ...(workspaceId === null ? {} : { workspaceId }),
      });
    } catch (error) {
      showToast(collectionRefusalToast(error, words().createFailed));
      return;
    }
    if (askName) {
      store.ask(made.id);
    }
    await move(client, made, { kind: 'put', ids, made: true });
  }

  /** Renames `collection` to `name` (already trimmed); the history keeps the old name for the undo. */
  async function rename(collection: Collection, name: string): Promise<boolean> {
    const write = async (value: string): Promise<void> => {
      try {
        await client.collections.rename({ id: collection.id, name: value });
      } catch (error) {
        throw errorCode(error) === 'NOT_FOUND' ? new ActEnded() : error;
      }
    };
    try {
      await client.collections.rename({ id: collection.id, name });
    } catch (error) {
      showToast(collectionRefusalToast(error, words().renameFailed));
      return false;
    }
    recordAct({
      label: words().renamed(name),
      mark: 'collection',
      undo: () => write(collection.name),
      redo: () => write(name),
    });
    return true;
  }

  return {
    put: (collection: Collection, ids: readonly FrameId[]) =>
      move(client, collection, { kind: 'put', ids }),
    take: (collection: Collection, ids: readonly FrameId[]) =>
      move(client, collection, { kind: 'take', ids }),
    create,
    rename,
    remove: (collection: Collection, restored?: (again: Collection) => void) =>
      remove(
        client,
        collection,
        () => queryClient.invalidateQueries({ queryKey: orpc.collections.key() }),
        restored,
      ),
  };
}
