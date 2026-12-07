import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import { queueAgain } from './queue-again.ts';

import type { DownloadCancel } from './downloads-model.ts';
import type { HelperId, ModelFileRef } from '@onart/contracts';

/** The toast of a stop: «Завантаження зупинено» with «Скасувати», which queues the same files again (the `.part` resumes), and the redo that stops them once more. */
function stoppedToast(undo: () => Promise<unknown>, redo: () => Promise<unknown>): void {
  showToast({
    text: w().web.entities.downloads.stopped,
    mark: 'download',
    // the flips rethrow a refusal for the history to tell (a section's `download` shows it as its own fact line instead)
    undo: async () => {
      await undo();
    },
    redo: async () => {
      await redo();
    },
  });
}

/**
 * What stops a download, for all five doors (the bar's popover, the «Моделі зображень», «LoRA», «Асистент» and «Допоміжні моделі» catalogs): the cancel call of
 * the catalog and, when something was stopped, the toast «Завантаження зупинено» [Скасувати] that queues it again and a history row. A model's
 * stop takes all its files (`models.cancelDownload { target }`, every model's without a target); a LoRA or a GGUF file stops alone, and a
 * LoRA is queued again for its `model`, the adapter it was queued for. The row leaves the list when the `cancelled` event arrives; a studio
 * that does not answer says so in a toast.
 */
export function useDownloadStop() {
  const { client } = useStudioApi();

  async function stopModels(
    target: string | undefined,
    file: ModelFileRef | undefined,
  ): Promise<void> {
    const { cancelled } = await client.models.cancelDownload(
      file === undefined ? (target === undefined ? undefined : { target }) : { file },
    );
    if (cancelled.length === 0) {
      return;
    }
    const files = cancelled.map(({ target: owner, role, variant }) => ({
      target: owner,
      role,
      ...(variant === undefined ? {} : { variant }),
    }));
    stoppedToast(
      () => queueAgain(client, { catalog: 'models', files }),
      async () => {
        for (const stopped of new Set(files.map((one) => one.target))) {
          await client.models.cancelDownload(file === undefined ? { target: stopped } : { file });
        }
      },
    );
  }

  async function stopLora(repo: string, path: string, model: string | undefined): Promise<void> {
    const { cancelled } = await client.loras.cancelDownload({ repo, path });
    if (cancelled) {
      stoppedToast(
        () => queueAgain(client, { catalog: 'loras', repo, path, model }),
        () => client.loras.cancelDownload({ repo, path }),
      );
    }
  }

  async function stopLlm(repo: string, path: string): Promise<void> {
    const { cancelled } = await client.llm.cancelDownload({ repo, path });
    if (cancelled) {
      stoppedToast(
        () => queueAgain(client, { catalog: 'llm', repo, path }),
        () => client.llm.cancelDownload({ repo, path }),
      );
    }
  }

  async function stopHelper(id: HelperId): Promise<void> {
    const { cancelled } = await client.helpers.cancel({ id });
    if (cancelled.length > 0) {
      stoppedToast(
        () => queueAgain(client, { catalog: 'helpers', id }),
        async () => {
          await client.helpers.cancel({ id });
        },
      );
    }
  }

  /** Stops what `what` names. */
  async function stop(what: DownloadCancel): Promise<void> {
    try {
      if (what.catalog === 'models') {
        await stopModels(what.target, what.file);
      } else if (what.catalog === 'loras') {
        await stopLora(what.repo, what.path, what.model);
      } else if (what.catalog === 'helpers') {
        await stopHelper(what.id);
      } else {
        await stopLlm(what.repo, what.path);
      }
    } catch {
      showToast({ text: w().common.backendLost, failed: true });
    }
  }

  return { stop };
}
