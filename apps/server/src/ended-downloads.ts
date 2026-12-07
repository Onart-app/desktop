import { downloadFileKey } from '@onart/contracts';
import { conflictRefusal, firstPartOf } from '@onart/core';

import { makeDownloadLedger } from './download-ledger.ts';

import type {
  ActiveDownload,
  DownloadFileRef,
  DownloadLeftover,
  EndedDownloads,
  FailedDownload,
  FailedDismissed,
  LeftoverDeleted,
} from '@onart/contracts';
import type { EventBus } from '@onart/core';
import type { HelperHubRoutes } from './helper-hub.ts';
import type { LoraHubRoutes } from './lora-hub.ts';
import type { ModelFilesRoutes } from './model-files.ts';

/** The `models.endedDownloads | dismissFailed | deleteLeftover` use cases. */
export interface EndedDownloadsRoutes {
  /**
   * The kept failures and the `.part` leftovers on disk. A leftover is left out while its file is queued or downloading or
   * is a kept failure (that row already offers the retry); a LoRA's carries the adapter the studio remembers for it.
   */
  list(): Promise<EndedDownloads>;
  /** Forgets one kept failure; the file on disk is not touched. */
  dismissFailed(file: DownloadFileRef): FailedDismissed;
  /**
   * Deletes the `.part` of one file.
   * @throws AppError `NOT_FOUND` (no leftover), `CONFLICT` (`downloading`)
   */
  deleteLeftover(file: DownloadFileRef): Promise<LeftoverDeleted>;
}

/** What {@link buildEndedDownloads} is built from. */
interface EndedDownloadsContext {
  readonly bus: Pick<EventBus, 'subscribe'>;
  /** The model files' `.part` leftovers, and the name a model has. */
  readonly modelFiles: Pick<ModelFilesRoutes, 'leftovers' | 'modelName'>;
  /** The name of a LoRA repo (its `title`, when it is not the repo's last segment) and of the adapter a LoRA was queued for. */
  readonly loraHub: Pick<LoraHubRoutes, 'titleOf' | 'modelNameOf'>;
  /** The helper models' leftovers (only files the helper hub proves the studio's own: the seed's hash or an origin) and a row's name. */
  readonly helperHub: Pick<HelperHubRoutes, 'leftovers' | 'titleOf'>;
  /** Every file on the chain now (`models.downloads`): a leftover is not one of these, and none of these can be deleted. */
  readonly active: () => readonly ActiveDownload[];
}

/**
 * The ended file with the names its row reads by: the `title` its catalog shows (a LoRA repo's, a helper row's; a GGUF repo's name is its
 * id's last segment, which the list falls back to) and, for a LoRA, the name of the model it was queued for (`modelName`). A model's file
 * is named by its own `modelName` already; a name the catalog does not know stays off, and the list falls back to the id.
 */
const named = async <F extends FailedDownload | DownloadLeftover>(
  file: F,
  { loraHub, helperHub }: Pick<EndedDownloadsContext, 'loraHub' | 'helperHub'>,
): Promise<F> => {
  const title =
    file.catalog === 'loras'
      ? await loraHub.titleOf(file.repo)
      : file.catalog === 'helpers'
        ? await helperHub.titleOf(file.id)
        : undefined;
  const model =
    file.catalog === 'loras' && file.model !== undefined
      ? loraHub.modelNameOf(file.model)
      : undefined;
  return {
    ...file,
    ...(title === undefined ? {} : { title }),
    ...(model === undefined ? {} : { modelName: model }),
  };
};
/**
 * A file's key for the chain check: a helper model's id with its letter case folded, as its `.part` is found (Windows does not tell
 * `X.pth` from `x.pth`), so an id in another case can neither list nor delete the `.part` of a file on the chain.
 */
const chainKey = (file: DownloadFileRef): string =>
  file.catalog === 'helpers' ? downloadFileKey(file).toLowerCase() : downloadFileKey(file);

/**
 * Every key a file on the chain stands for: its own and, for one part of a split GGUF set, the key of the set (its first part's path with `set`), so
 * the finished parts of a set are neither listed nor deleted while any part of it is queued or downloading.
 */
const chainKeys = (file: DownloadFileRef): string[] => {
  if (file.catalog !== 'llm' || 'set' in file) {
    return [chainKey(file)];
  }
  const first = firstPartOf(file.path);
  return first === undefined
    ? [chainKey(file)]
    : [chainKey(file), chainKey({ catalog: 'llm', repo: file.repo, path: first, set: true })];
};

/**
 * The downloads that ended without their file: the failures the studio keeps off the event stream, and the
 * `.part` files that a stopped download left in the download root. Nothing here deletes by itself: a `.part` goes only on
 * `deleteLeftover`, because the file keeps the resume.
 */
export const buildEndedDownloads = (context: EndedDownloadsContext): EndedDownloadsRoutes => {
  const ledger = makeDownloadLedger(context.bus, context.modelFiles.modelName);
  const onChain = (): Set<string> => new Set(context.active().flatMap(chainKeys));
  return {
    list: async () => {
      const failed = ledger.failed();
      const skipped = onChain();
      for (const row of failed) {
        skipped.add(chainKey(row));
      }
      const leftovers = [
        ...(await context.modelFiles.leftovers.list()),
        ...(await context.helperHub.leftovers.list()),
      ]
        .filter((row) => !skipped.has(chainKey(row)))
        .map((row): DownloadLeftover => {
          if (row.catalog !== 'loras') {
            return row;
          }
          const model = ledger.adapterOf(row);
          return model === undefined ? row : { ...row, model };
        });
      return {
        failed: await Promise.all(failed.map((row) => named(row, context))),
        leftovers: await Promise.all(leftovers.map((row) => named(row, context))),
      };
    },
    dismissFailed: (file) => ({ dismissed: ledger.dismiss(file) }),
    deleteLeftover: async (file) => {
      // checked before the look and again right before the delete: a download queued in between keeps its `.part`
      const refuseOnChain = (): void => {
        if (onChain().has(chainKey(file))) {
          throw conflictRefusal(
            'downloading',
            'The file is queued or downloading: stop it first, then delete what it left',
            { ...file },
          );
        }
      };
      refuseOnChain();
      return {
        freedBytes:
          file.catalog === 'helpers'
            ? await context.helperHub.leftovers.remove(file.id, refuseOnChain)
            : await context.modelFiles.leftovers.remove(file, refuseOnChain),
      };
    },
  };
};
