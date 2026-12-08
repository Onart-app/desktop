import { w } from '../i18n/index.ts';
import { formatGb, formatMb, formatPercent } from './format.ts';
import { failureLine, fileKey, KEY_WORDS } from './hub-words.ts';

import type { DoorState } from './remote-door.ts';
import type { HubFileState, SourceKeyName } from '@onart/contracts';

const GIB = 1024 ** 3;

const words = () => w().web.shared.lib.hubSlot;

/** A hub file's size: «295MB» under a gibibyte, «4,2GB» above (the model files' unit, `formatGb`). */
export function formatFileSize(bytes: number): string {
  return bytes >= GIB ? formatGb(bytes) : formatMb(bytes);
}

/** How far a transfer is, «4,2 з 13,3GB» or «80 з 295MB» under a gibibyte: the unit of {@link formatFileSize}, left off the first figure. */
export function formatProgress(received: number, total: number): string {
  return total >= GIB
    ? words().progress(formatGb(received, false), formatGb(total))
    : words().progress(formatMb(received).replace(/MB$/, ''), formatMb(total));
}

/** How far a starter model's download is, as the first run's row of it says. */
export interface StarterProgress {
  /** The part being fetched now («Кодувальник тексту»); null while none is told. */
  part: string | null;
  /** «6,1 з 16,6GB». */
  amount: string;
  /** «37 %». */
  percent: string;
  /** 0..1, for the bar. */
  fraction: number;
}

/** What a row's or a file's trailing slot (and the word before it) says, decided from the file's state. */
export interface SlotView {
  /** The word in the word slot: «у черзі», «42%», «не вдалося»; null when the check or the icon says it all. */
  word: string | null;
  /** The hover of the word, one Ukrainian line: why a download failed (never the raw message, it is English). */
  title: string | undefined;
  /** The trailing 32 px slot: a download icon, a cancel ×, the white check of a file that is here, or nothing. */
  action: 'download' | 'cancel' | 'installed' | null;
  /** The accessible name and tooltip of the slot. */
  label: string;
  /** A download of the file is queued or on its way. A phone has no × but is running all the same: the model's status row reads this, never the word. */
  running: boolean;
  /** The file is here because the user placed it: the line shows the `hand` icon and no trash. */
  placed?: true;
  /** Why the slot's button is refused on this device (the right «Моделі» is off on the PC): the button stays, dimmed, with this tooltip; absent while it works. */
  refused?: string | undefined;
  /** The download needs a key that is not stored: the button wears a lock in place of the install icon, and `refused` says which key. */
  locked?: true;
}

/**
 * What the slot needs besides the file: the session's failures by `fileKey` and what this device may do. A `phone` (a device that is not this PC) has the
 * check alone, unless `door` — the door of the right «Моделі» — is given: open, its slot acts as the PC's; shut, the same buttons stand refused with the door's reason.
 */
export interface SlotContext {
  failures: Readonly<Record<string, { reason: string }>>;
  phone: boolean;
  door?: DoorState | undefined;
  /** The file's repo needs a key or token of this source and none is stored: the page draws the key row. */
  needsKey?: SourceKeyName | undefined;
  /** The source is known to refuse the download without the key (a Civitai refusal, a gated Hugging Face repo): the download stands locked for `needsKey`'s source. */
  keyLocked?: true | undefined;
}

/** Whether the download and stop buttons are drawn for this device: the PC, or a device that has a door for them (open or shut). */
export const actsShown = (ctx: Pick<SlotContext, 'phone' | 'door'>): boolean =>
  !ctx.phone || ctx.door !== undefined;

/** The reason the buttons are refused on this device: the door is shut; undefined on the PC and while the door is open. */
export const refusedBy = (ctx: Pick<SlotContext, 'phone' | 'door'>): string | undefined =>
  ctx.phone && ctx.door?.open === false ? ctx.door.reason : undefined;

/** The slot with nothing in it. */
export const NO_SLOT: SlotView = {
  word: null,
  title: undefined,
  action: null,
  label: '',
  running: false,
};

/** The slot of a file that is here: the white check. */
export const INSTALLED_SLOT: SlotView = {
  ...NO_SLOT,
  action: 'installed',
  get label() {
    return w().common.installed;
  },
};

/** The slot of a hub file that is here because the user placed it: the same check, and its tooltip says so. */
const PLACED_SLOT: SlotView = {
  ...NO_SLOT,
  action: 'installed',
  get label() {
    return `${w().common.installed}: ${w().web.shared.lib.hubWords.placedByHand}`;
  },
  placed: true,
};

/**
 * The last failure of a file the slot shows. A refusal for want of a key (`gated`) while the repo stands locked for it is the lock itself (the button says which key),
 * no failure to retry.
 */
function failureOf(
  repo: string,
  path: string,
  ctx: SlotContext,
): SlotContext['failures'][string] | undefined {
  const last = ctx.failures[fileKey(repo, path)];
  return last?.reason === 'gated' && ctx.keyLocked === true ? undefined : last;
}

/**
 * The slot of one hub file, for both catalogs: present → the white check; downloading → «42%» and ×; queued →
 * «у черзі» and ×; missing → the download icon «Завантажити (4,2GB)», after a failure with «не вдалося» in the word slot. `hidden` is
 * the catalog's own «this file is never downloaded» (a LoRA the header says does not fit, a split GGUF): no icon, hidden, not disabled.
 * A phone gets the check alone, until it has a `door` ({@link SlotContext}).
 */
export function hubFileSlot(
  repo: string,
  file: { path: string; bytes: number; state: HubFileState },
  hidden: boolean,
  ctx: SlotContext,
): SlotView {
  const { state } = file;
  if (state.state === 'present') {
    return state.byHand === true ? PLACED_SLOT : INSTALLED_SLOT;
  }
  const cancel = actsShown(ctx) ? 'cancel' : null;
  const cancelLabel = actsShown(ctx) ? w().common.stopDownload : '';
  const refused = refusedBy(ctx);
  if (state.state === 'downloading') {
    return {
      ...NO_SLOT,
      word: formatPercent(state.percent),
      action: cancel,
      label: cancelLabel,
      running: true,
      refused,
    };
  }
  if (state.state === 'queued') {
    return {
      ...NO_SLOT,
      word: words().queued,
      action: cancel,
      label: cancelLabel,
      running: true,
      refused,
    };
  }
  if (hidden || !actsShown(ctx)) {
    return NO_SLOT;
  }
  const failure = failureOf(repo, file.path, ctx);
  return {
    word: failure === undefined ? null : words().failed,
    title: failure === undefined ? undefined : failureLine(failure.reason, repo),
    action: 'download',
    label: w().common.withSize(
      failure === undefined ? w().common.download : w().common.retry,
      formatFileSize(file.bytes),
    ),
    running: false,
    ...refusalOfMissing(refused, ctx),
  };
}

/** What stops the download of a file that is not here: the device's own refusal first, else the lock of a key that is not stored (the button wears a lock and says which key). A key the source has not refused (`keyLocked` absent) leaves the download open. */
function refusalOfMissing(
  refused: string | undefined,
  { needsKey, keyLocked }: Pick<SlotContext, 'needsKey' | 'keyLocked'>,
): Pick<SlotView, 'refused' | 'locked'> {
  if (refused !== undefined || needsKey === undefined || keyLocked !== true) {
    return { refused };
  }
  return { refused: KEY_WORDS[needsKey].lock, locked: true };
}

/** The part of a hub download event (`loras.download`, `llm.download`) that says how far a file is. */
export interface HubDownloadProgress {
  state: 'queued' | 'downloading' | 'downloaded' | 'failed' | 'cancelled';
  received: number;
  total: number;
  percent: number;
}

/** The file state a hub download progress event writes into the cache; null for an end, which the cache reads again instead. */
export function hubFileStateOf(event: HubDownloadProgress): HubFileState | null {
  if (event.state === 'queued') {
    return { state: 'queued' };
  }
  if (event.state === 'downloading') {
    return {
      state: 'downloading',
      received: event.received,
      total: event.total,
      percent: event.percent,
    };
  }
  return null;
}

/** The hub download events that end a file: the file is present or missing again, so the lists are read again. */
export const HUB_DOWNLOAD_ENDS: ReadonlySet<HubDownloadProgress['state']> = new Set([
  'downloaded',
  'failed',
  'cancelled',
]);

/** How far a repo's download is (`download` of a hub row, an event's `run`): the studio's figure over every file of the repo. */
type RepoDownload = { received: number; percent: number } | undefined;

/** The word of a repo's download on its row: «у черзі» before the first byte arrives, then the studio's «42%»; null when no file of the repo is in flight. */
export const repoDownloadWord = (download: RepoDownload): string | null =>
  download === undefined
    ? null
    : download.received === 0
      ? words().queued
      : formatPercent(download.percent);

/**
 * The slot of a repo's row with the word of the repo's download (`repoDownloadWord`): the studio's figure for the repo, the one the
 * downloads list and the top bar say, never the percent of one of its files; the slot keeps its stop when it has one. With no word
 * (no download in flight) the slot stays as it is.
 */
export function repoRunSlot(slot: SlotView, word: string | null | undefined): SlotView {
  if (word === null || word === undefined) {
    return slot;
  }
  return slot.running ? { ...slot, word } : { ...NO_SLOT, word, running: true };
}
