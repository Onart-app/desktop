import type { DeleteKind } from './delete-words.ts';
import type { StudioClient, StudioQueries } from '../../shared/api/index.ts';
import type { Deleted, HoldId, StorageBuildRemoved, StorageFree, Undone } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/**
 * The studio call that deletes `id` of the catalog `kind` (a «Моделі зображень» or «Асистент» id, a LoRA catalog name, a helper model's row id). `vision` is one vision file of the
 * «Асистент» (`llm.deleteFile`, forced: the quants that pair it lose their vision, which the note names) rather than a model with its projector. `forGood` is his answer to the
 * ask after a file the Recycle Bin cannot hold: the same delete goes again with the word.
 */
export function deleteCall(
  client: StudioClient,
  kind: DeleteKind,
  id: string,
  { vision = false, forGood = false }: { vision?: boolean; forGood?: boolean } = {},
): Promise<Deleted> {
  const word = forGood ? { forGood: true as const } : {};
  if (kind === 'model') {
    return client.models.delete({ id, ...word });
  }
  if (kind === 'lora') {
    return client.loras.delete({ name: id, ...word });
  }
  if (kind === 'helper') {
    return client.helpers.delete({ id, ...word });
  }
  return vision
    ? client.llm.deleteFile({ id, force: true, ...word })
    : client.llm.delete({ id, ...word });
}

/**
 * The studio call that deletes one file of an image model (`models.deleteFile`) the way a row of «Дисковий простір» names it, forced: the models that need the file
 * stop working and come back in `broken`. `forGood` is his answer to the ask after a file the Recycle Bin cannot hold.
 */
export function deleteFileCall(
  client: StudioClient,
  file: Extract<StorageFree, { via: 'model-file' }>,
  { forGood = false }: { forGood?: boolean } = {},
): Promise<Deleted> {
  return client.models.deleteFile({
    model: file.model,
    root: file.root,
    path: file.path,
    force: true,
    ...(forGood ? { forGood: true as const } : {}),
  });
}

/**
 * The studio call that removes the engine build, or the wheels of a stopped install, that a row of «Дисковий простір» names
 * (`storage.removeBuild`): it cannot be undone.
 */
export const removeBuildCall = (
  client: StudioClient,
  file: Extract<StorageFree, { via: 'engine-build' | 'engine-cache' }>,
): Promise<StorageBuildRemoved> => client.storage.removeBuild({ key: file.key });

/** The studio call that brings hold `holdId` of the catalog `kind` back. */
export const undoCall = (
  client: StudioClient,
  kind: DeleteKind,
  holdId: HoldId,
): Promise<Undone> => {
  switch (kind) {
    case 'model':
      return client.models.undoDelete({ holdId });
    case 'llm':
      return client.llm.undoDelete({ holdId });
    case 'helper':
      return client.helpers.undoDelete({ holdId });
    case 'lora':
      return client.loras.undoDelete({ holdId });
  }
};

/** The «LoRA» list reads again at once: `loras.hub` (what the studio announces) refreshes only the hub's lists, and the row must go with the file. */
export function refreshInstalled(
  queryClient: QueryClient,
  orpc: StudioQueries,
  kind: DeleteKind,
): void {
  if (kind === 'lora') {
    void queryClient.invalidateQueries({ queryKey: orpc.loras.list.key() });
  }
}
