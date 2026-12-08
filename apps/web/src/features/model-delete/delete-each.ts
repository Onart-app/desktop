import { deleteCall, refreshInstalled } from './delete-calls.ts';
import { recycleRefusal } from './delete-asks.ts';

import type { StudioClient, StudioQueries } from '../../shared/api/index.ts';
import type { useForGoodAsk } from './delete-asks.ts';
import type { DeleteKind } from './delete-words.ts';
import type { Deleted } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/**
 * What one `remove` may be told besides the ids: one file of «Файли» (`file`), one vision file (`vision`), the models that need that file (`usedBy`),
 * and the toast's words when the delete did more than its kind says (`text`: a quant's moved choice).
 */
export interface DeleteOptions {
  file?: boolean;
  vision?: boolean;
  usedBy?: readonly string[];
  text?: string;
}

/** What {@link makeDeleteEach} acts through. */
export interface DeleteEachDeps {
  client: StudioClient;
  queryClient: QueryClient;
  orpc: StudioQueries;
  ask: ReturnType<typeof useForGoodAsk>;
}

/**
 * Deletes each id of a catalog in turn: a file of his the Recycle Bin cannot hold is asked once («Видалити назавжди?») and goes again with the word, `goods`
 * keeping the ids that did (an undo's redo sends them so). What went before a refusal (`failure`) or his «no» is still undoable, so it stays in `done`.
 */
export function makeDeleteEach({ client, queryClient, orpc, ask }: DeleteEachDeps) {
  async function callOne(
    kind: DeleteKind,
    id: string,
    vision: boolean,
    goods: Set<string>,
  ): Promise<Deleted | null> {
    try {
      return await deleteCall(client, kind, id, { vision, forGood: goods.has(id) });
    } catch (error) {
      const refused = recycleRefusal(error, id.split(/[/\\]/).pop() ?? id);
      if (refused === null) {
        throw error;
      }
      if (!(await ask.ask(refused))) {
        return null;
      }
      goods.add(id);
      return deleteCall(client, kind, id, { vision, forGood: true });
    }
  }

  return async (kind: DeleteKind, ids: readonly string[], options: DeleteOptions) => {
    const done: Deleted[] = [];
    const goods = new Set<string>();
    let failure: { error: unknown } | null = null;
    try {
      for (const id of ids) {
        const one = await callOne(kind, id, options.vision === true, goods);
        if (one === null) {
          break;
        }
        done.push(one);
        refreshInstalled(queryClient, orpc, kind);
      }
    } catch (error) {
      failure = { error };
    }
    return { done, goods, failure };
  };
}
