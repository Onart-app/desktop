import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';
import { ref } from 'vue';

import { useDownloadStop } from '../../entities/downloads/index.ts';
import { refusalOf } from '../../entities/model-files/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useStaleRefusal } from '../../shared/lib/index.ts';
import { copyWithToast, showToast } from '../../shared/ui/index.ts';

import type { DiffusionHub, ModelFileRef, ModelTargetFiles } from '@onart/contracts';

const t = () => w().web.widgets.cSettingsModels;

/**
 * What the section's buttons do: queue files, stop the queue or one file, copy a damaged copy's path, open a model's folder.
 * A download of a model's files sends `{ files }` — the missing, unqueued refs, all of them or one target's — so what is
 * sent is what the user saw; a row of the catalog sends `{ targets }` (`downloadModels`: the chosen files of a model that may have
 * no file in the listing yet). `files` reads the cached listing (a refusal names its file from it). The answer is not written
 * anywhere: the `models.download` events carry the queue into the cache.
 */
export function useModelActions(files: () => readonly ModelTargetFiles[] | undefined) {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const { stop: stopDownload } = useDownloadStop();

  /** Why the last download did not start, as the parts of one fact line; null when it did. */
  const refusal = useStaleRefusal<string[]>();
  /** A request is on its way (the button waits). */
  const sending = ref(false);

  // a refusal names a target and a role, never a variant: the file it means is the damaged one (a role may list several variants)
  const nameOf = (target: string, role: string): string | undefined => {
    const ofRole =
      files()
        ?.find((one) => one.id === target)
        ?.files.filter((file) => file.role === role) ?? [];
    return (ofRole.find((file) => file.status.state === 'damaged') ?? ofRole[0])?.name;
  };

  /** Sends one `models.download` or `models.install`. A refusal shows under the button; the listing is fetched again, because the refusal says it changed. */
  async function send(call: () => Promise<unknown>, refresh: boolean): Promise<void> {
    if (sending.value) {
      return;
    }
    sending.value = true;
    refusal.value = null;
    try {
      await call();
      if (refresh) {
        // a model that had no file in the listing joins it now
        void queryClient.invalidateQueries({ queryKey: orpc.models.files.key() });
      }
    } catch (error) {
      refusal.value = refusalOf(error, nameOf);
      void queryClient.invalidateQueries({ queryKey: orpc.models.files.key() });
    } finally {
      sending.value = false;
    }
  }

  /** Queues `refs`. */
  async function download(refs: readonly ModelFileRef[]): Promise<void> {
    if (refs.length > 0) {
      await send(() => client.models.download({ files: [...refs] }), false);
    }
  }

  /** Queues the chosen files of whole models that are not on disk yet (a catalog row's download). */
  const downloadModels = (ids: readonly string[]) =>
    ids.length === 0
      ? Promise.resolve()
      : send(() => client.models.download({ targets: [...ids] }), true);

  /** «Встановити» of a Hugging Face repo that runs: its file at the commit the row was read at, with the family's missing parts. */
  const installRepo = ({ repo, revision }: Pick<DiffusionHub, 'repo' | 'revision'>) =>
    revision === undefined
      ? Promise.resolve()
      : send(() => client.models.install({ repo, revision }), true);

  /**
   * Stops the queued and running downloads of the model `target` (a catalog row's or a card's ×); the toast's
   * «Скасувати» queues the same files again (the `.part` resumes).
   */
  function stop(target: string): Promise<void> {
    return stopDownload({ catalog: 'models', target });
  }

  /** Stops one file (a row's ×): the model's other files keep their turn; the toast's «Скасувати» queues it again. */
  function stopFile(ref: ModelFileRef): Promise<void> {
    return stopDownload({ catalog: 'models', target: ref.target, file: ref });
  }

  /** Puts a damaged copy's path on the clipboard. */
  async function copyPath(path: string): Promise<void> {
    await copyWithToast(path, t().pathCopied);
  }

  /** «Відкрити теку»: the folder of the model's main weights file opens in Explorer (`models.openFolder`); a toast says when it did not. */
  async function openFolder(id: string): Promise<void> {
    try {
      await client.models.openFolder({ id });
    } catch {
      showToast({ text: w().common.folderNotOpened, failed: true });
    }
  }

  /** The folder a model file of his own is dropped into opens in Explorer (`models.openFolder`): `checkpoints` for a whole file, `diffusion_models` for a bare diffusion part. */
  async function openDrop(drop: 'checkpoints' | 'diffusion_models'): Promise<void> {
    try {
      await client.models.openFolder({ drop });
    } catch {
      showToast({ text: w().common.folderNotOpened, failed: true });
    }
  }

  return {
    refusal,
    sending,
    download,
    downloadModels,
    installRepo,
    stop,
    stopFile,
    copyPath,
    openFolder,
    openDrop,
  };
}
