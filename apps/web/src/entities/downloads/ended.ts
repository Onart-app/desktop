import { useQuery, useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { ENDED_WORDS } from './ended-words.ts';
import { useDismissedFailures } from './stores.ts';

import type { DownloadFileRef } from '@onart/contracts';

/**
 * The downloads that ended without their file (`models.endedDownloads`): the failures the studio keeps and the `.part` files of
 * stopped downloads. `patchDownloads` reads the list again at every event that starts, ends or stops a file, so it needs no refetch
 * of its own. `data` is undefined until the studio answered.
 */
export function useEndedDownloads() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.models.endedDownloads.queryOptions());
}

/** The identity of a file, without the progress and the names the lists carry: what `dismissFailed` and `deleteLeftover` take. */
function fileRefOf(file: DownloadFileRef): DownloadFileRef {
  return file.catalog === 'models'
    ? {
        catalog: 'models',
        target: file.target,
        role: file.role,
        ...(file.variant === undefined ? {} : { variant: file.variant }),
      }
    : file.catalog === 'helpers'
      ? { catalog: 'helpers', id: file.id }
      : 'sha256' in file
        ? { catalog: file.catalog, sha256: file.sha256 }
        : 'set' in file
          ? { catalog: 'llm', repo: file.repo, path: file.path, set: true }
          : { catalog: file.catalog, repo: file.repo, path: file.path };
}

/**
 * What ends an ended file's row: `dismiss` forgets a failure (its file is untouched), `dismissAll` forgets every failure listed (the list's
 * «Очистити»; every catalog's row forgets it as well, `useDismissedFailures`), `remove` deletes the `.part` of a stopped download. Both are PC-only. The list is read again afterwards, since no event announces either; a refusal is told in a toast.
 * Call it in `setup`.
 */
export function useEndedActions() {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const gone = useDismissedFailures();

  async function reread(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: orpc.models.endedDownloads.key() });
  }

  async function dismiss(file: DownloadFileRef): Promise<void> {
    await dismissAll([file]);
  }

  async function dismissAll(files: readonly DownloadFileRef[]): Promise<void> {
    const results = await Promise.allSettled(
      files.map((file) => client.models.dismissFailed(fileRefOf(file))),
    );
    if (results.some((result) => result.status === 'rejected')) {
      showToast({ text: ENDED_WORDS.dismissFailed, failed: true });
    }
    gone.dismissed(files.filter((_, at) => results[at]?.status === 'fulfilled'));
    await reread();
  }

  async function remove(file: DownloadFileRef): Promise<void> {
    try {
      await client.models.deleteLeftover(fileRefOf(file));
    } catch {
      showToast({ text: ENDED_WORDS.deleteFailed, failed: true });
    }
    await reread();
  }

  return { dismiss, dismissAll, remove };
}
