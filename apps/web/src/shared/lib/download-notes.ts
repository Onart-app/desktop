import { ref } from 'vue';

import { fileKey } from './hub-words.ts';

/** A file's last failure: the downloader's slug and its raw message (only ever a hover). */
export interface DownloadFailure {
  reason: string;
  message: string;
}

/** The part of a hub download event (`llm.download`, `loras.download`) the notes read. */
export interface DownloadEvent {
  repo: string;
  path: string;
  /** The catalog name the file will have. */
  name: string;
  state: 'queued' | 'downloading' | 'downloaded' | 'failed' | 'cancelled';
  error?: DownloadFailure | undefined;
}

/** A file that has just finished downloading: counts up, so a watcher sees every one. */
interface DownloadedSignal {
  seq: number;
  /** The catalog name the file will have. */
  name: string;
}

/**
 * What a session knows about a hub catalog's downloads that the card cannot say (UI state, for the stores of «LoRA» and «Асистент»): the
 * last failure of each file by `fileKey` (the studio only says «missing» afterwards), cleared when the file is queued again, and a
 * signal for each file that arrives (`arrives` says which: the «Асистент» store counts a model file, not a projector). `note` takes one
 * event in; `app/event-cache.ts` feeds it; `forget` drops a failure the user dismissed (`app/dismissed-watch.ts`). Call it inside a store's setup.
 */
export function useDownloadNotes<Event extends DownloadEvent>(arrives: (event: Event) => boolean) {
  const failures = ref<Record<string, DownloadFailure>>({});
  const downloaded = ref<DownloadedSignal>({ seq: 0, name: '' });

  /** Forgets a file's failure (`fileKey`): the user dismissed it where the studio lists it, so no row says «не вдалося» for it any more. */
  function forget(key: string): void {
    failures.value = Object.fromEntries(Object.entries(failures.value).filter(([k]) => k !== key));
  }

  function note(event: Event): void {
    const key = fileKey(event.repo, event.path);
    if (event.state === 'queued') {
      forget(key);
    } else if (event.state === 'failed') {
      failures.value[key] = event.error ?? { reason: 'other', message: '' };
    } else if (event.state === 'downloaded' && arrives(event)) {
      downloaded.value = { seq: downloaded.value.seq + 1, name: event.name };
    }
  }

  return { failures, downloaded, note, forget };
}
