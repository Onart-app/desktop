import { computed } from 'vue';

import { drawnRow, installedStatus, statusRow } from './hub-installed.ts';
import { actsShown, refusedBy } from './hub-slot.ts';

import type { StatusFetch } from './hub-installed.ts';
import type { DoorState } from './remote-door.ts';

/** What a hub catalog's page (LoRA, LLM) gives the status row: the card the list draws for the repo and what of it is on this PC. */
export interface HubStatusSource {
  /** The card the list draws for the repo, with its slot (`loraCard`, `llmCard`); undefined while the answer is awaited. */
  listed: () => (StatusFetch & { file: string | undefined }) | undefined;
  /** What the repo's files here take on disk; null when none of them is here. */
  bytes: () => number | null;
  /** The device is not this PC: the row offers no «Відкрити теку», and no other action unless `door` says so. */
  phone: () => boolean;
  /** The door of the right «Моделі» for a device that is not this PC: open, the row installs, stops and deletes as on the PC; shut, those buttons stand refused with its reason. Absent: a phone has none. */
  door?: () => DoorState | undefined;
  /** Why «Видалити» cannot work now; null when it can. */
  blocked: () => string | null;
  /** The studio may delete something of the repo here (a file placed by hand is the user's); every file counts when absent. */
  removable?: () => boolean;
  /** Downloads (or, with `cancel`, stops) the file `path` of the repo: what the page emits. */
  send: (path: string, cancel: boolean) => void;
}

/** The emits of a hub catalog's model page that a status row sends through: a file `path` of `repo` to download or to stop. */
type FileEmits = ((event: 'download', repo: string, path: string) => void) &
  ((event: 'cancel', repo: string, path: string) => void);

/** The status row's `send` of a page that emits `download` and `cancel` with the repo and the path. */
export function sendThrough(
  emit: FileEmits,
  repo: () => string,
): (path: string, cancel: boolean) => void {
  return (path, cancel) => {
    if (cancel) {
      emit('cancel', repo(), path);
    } else {
      emit('download', repo(), path);
    }
  };
}

/**
 * The status row of a hub catalog's model page, for every catalog: `stateRow` is `statusRow` of what is on disk (`bytes`), what the card's slot does
 * (`listed`) and the device; `cardFile` is the file the card's slot acts on, which «Встановити» and «Скасувати» of the row send. The widget binds the one to `c-hub-detail` and
 * emits the other; `actOnCard(cancel)` is «Встановити» / «Скасувати» of the row, sent to `send` for the file the card's slot acts on; `send` is the source's, for a file row's download and ×.
 */
export function useHubStatusRow(source: HubStatusSource) {
  const stateRow = computed(() => {
    const listed = source.listed();
    const bytes = source.bytes();
    const device = { phone: source.phone(), door: source.door?.() };
    return listed === undefined
      ? null
      : drawnRow(
          statusRow({
            installed: installedStatus(bytes, !source.phone()),
            fetch: listed,
            removable: actsShown(device) && bytes !== null && (source.removable?.() ?? true),
            blocked: refusedBy(device) ?? source.blocked(),
          }),
          source.phone(),
        );
  });
  const cardFile = computed(() => source.listed()?.file);
  function actOnCard(cancel: boolean): void {
    const file = cardFile.value;
    if (file !== undefined) {
      source.send(file, cancel);
    }
  }
  return { stateRow, cardFile, actOnCard, send: source.send };
}
