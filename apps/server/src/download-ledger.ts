import { downloadFileKey } from '@onart/contracts';

import type { DownloadFileRef, FailedDownload, StudioEvent } from '@onart/contracts';
import type { EventBus } from '@onart/core';

/** The most failures the studio keeps, and the most LoRA adapters it remembers (a kept list is bounded). */
const LEDGER_DEPTH = 30;

/** What the ledger says when a `failed` event named no reason. */
const UNKNOWN_FAILURE: FailedDownload['error'] = {
  reason: 'other',
  message: 'The download failed',
};

/** What the studio remembers about the downloads that ended without their file. */
export interface DownloadLedger {
  /** The failures not tried again or dismissed, oldest first; a model's file carries its `modelName`. */
  failed(): FailedDownload[];
  /** Forgets one failure; whether the ledger held it. */
  dismiss(file: DownloadFileRef): boolean;
  /** The adapter a LoRA file was last queued for, while the ledger remembers it (a stopped LoRA is queued again for the same one). */
  adapterOf(file: DownloadFileRef): string | undefined;
}

/** The download events the ledger reads: the four catalogs' and the acts'. */
type DownloadEvent = Extract<
  StudioEvent,
  {
    type:
      | 'models.download'
      | 'loras.download'
      | 'llm.download'
      | 'helpers.download'
      | 'update.download'
      | 'engine.download'
      | 'llama.download';
  }
>;

/** The act a `<kind>.download` event belongs to. */
const ACT_OF_EVENT = {
  'update.download': 'update',
  'engine.download': 'engine',
  'llama.download': 'llama',
} as const;

const isDownloadEvent = (event: StudioEvent): event is DownloadEvent =>
  event.type === 'models.download' ||
  event.type === 'loras.download' ||
  event.type === 'llm.download' ||
  event.type === 'helpers.download' ||
  Object.hasOwn(ACT_OF_EVENT, event.type);

/** `Omit` on each member of a union, so the members stay told apart. */
type EachWithout<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A failed download without its reason: the file an event is about and how far it got. */
type StoppedFile = EachWithout<FailedDownload, 'error'>;

/** The file an event is about, with how far it got; the same identity `models.downloads` lists it by. */
const fileOf = (event: DownloadEvent): StoppedFile => {
  const { name, received, total } = event.data;
  if (event.type === 'models.download') {
    const { target, role, variant } = event.data;
    return {
      catalog: 'models',
      target,
      role,
      ...(variant === undefined ? {} : { variant }),
      name,
      received,
      total,
    };
  }
  if (event.type === 'helpers.download') {
    return { catalog: 'helpers', id: event.data.id, name, received, total };
  }
  if (
    event.type === 'update.download' ||
    event.type === 'engine.download' ||
    event.type === 'llama.download'
  ) {
    const { sha256, label } = event.data;
    return { catalog: ACT_OF_EVENT[event.type], sha256, label, name, received, total };
  }
  const { repo, path } = event.data;
  return {
    catalog: event.type === 'loras.download' ? 'loras' : 'llm',
    repo,
    path,
    ...(event.type === 'loras.download' && event.data.model !== undefined
      ? { model: event.data.model }
      : {}),
    name,
    received,
    total,
  };
};

/** Puts `value` at the end of `map` (the newest) and drops the oldest past {@link LEDGER_DEPTH}. */
const keepNewest = <V>(map: Map<string, V>, key: string, value: V): void => {
  map.delete(key);
  map.set(key, value);
  for (const oldest of [...map.keys()].slice(0, Math.max(0, map.size - LEDGER_DEPTH))) {
    map.delete(oldest);
  }
};

/**
 * The studio's list of failed downloads, read off the `*.download` events of the four catalogs and of the acts: a `failed` event adds the file with
 * its reason, and the next event of that file (it is queued again, runs, lands or is stopped) takes it off. The newest
 * {@link LEDGER_DEPTH} are kept, in memory, so the list is gone when the studio stops; it is the page-independent copy of what
 * the window used to hold for itself. `label` names a model's file in `models.list`'s words.
 */
export const makeDownloadLedger = (
  bus: Pick<EventBus, 'subscribe'>,
  label: (target: string) => string | undefined,
): DownloadLedger => {
  const failed = new Map<string, FailedDownload>();
  const adapters = new Map<string, string>();
  bus.subscribe((event) => {
    if (!isDownloadEvent(event)) {
      return;
    }
    const file = fileOf(event);
    const key = downloadFileKey(file);
    if (file.catalog === 'loras' && file.model !== undefined) {
      keepNewest(adapters, key, file.model);
    }
    if (event.data.state === 'failed') {
      keepNewest(failed, key, { ...file, error: event.data.error ?? UNKNOWN_FAILURE });
    } else {
      failed.delete(key);
    }
    if (event.data.state === 'downloaded') {
      adapters.delete(key);
    }
  });
  return {
    failed: () =>
      [...failed.values()].map((row) => {
        const modelName = row.catalog === 'models' ? label(row.target) : undefined;
        return modelName === undefined ? row : { ...row, modelName };
      }),
    dismiss: (file) => failed.delete(downloadFileKey(file)),
    adapterOf: (file) => adapters.get(downloadFileKey(file)),
  };
};
