import { w } from '../i18n/index.ts';
import { formatGb } from './format.ts';
import { formatFileSize } from './hub-slot.ts';

import type { HubFileState } from '@onart/contracts';

/** The part of a hub file (a LoRA, a quant, a projector) that tells whether it is here. */
interface HubFileHere {
  path: string;
  bytes: number;
  state: HubFileState;
}

/** What the status row of an installed model's page says: the size on disk and whether «Відкрити теку» is offered. */
export interface InstalledStatus {
  /** «4,2GB», «295MB»: what the model's files take on this disk. */
  size: string;
  /** «Відкрити теку» is offered: the PC only (the folder opens on the studio's screen). */
  folder: boolean;
}

/**
 * The status row under a model's card: ✓ «Встановлено», its size on disk and, on the PC only, «Відкрити теку». `bytes` is what the
 * model's files here take (`null`: nothing of it is on this PC, so there is no row); `pc` is the device (`isLoopbackHost`), never the window's
 * width. «Видалити», the row's other button, is the caller's (`removable`, `blocked`): it depends on what the studio may delete, not on this row.
 * The size is in the unit of the page's own file rows: a hub repo's (`formatFileSize`, «295MB» under a gibibyte), and `'model'` for a catalog model's
 * (`formatGb`, always «GB»), so the row, the card and «Файли» say one number in one unit.
 */
export function installedStatus(
  bytes: number | null,
  pc: boolean,
  unit: 'hub' | 'model' = 'hub',
): InstalledStatus | null {
  if (bytes === null) {
    return null;
  }
  return { size: unit === 'model' ? formatGb(bytes) : formatFileSize(bytes), folder: pc };
}

/** What the status row says while the model is not on disk, from the card's slot (`SlotView` + the size column): what it takes to fetch and what the slot does. */
export interface StatusFetch {
  /** «16,9GB»: what a download fetches; '' when the page holds several files and the studio has no single size. */
  size: string;
  /** «у черзі», «42%», «не вдалося», or null. */
  word: string | null;
  /** The word's hover (the reason of a failure). */
  hint?: string | undefined;
  /** The slot: `download` → «Встановити», `cancel` → «Скасувати»; null where nothing can be pressed (a phone, a repo of several files). */
  action: 'download' | 'cancel' | 'installed' | null;
  /** A download is queued or on its way (`SlotView.running`): the owner of the slot says it, the row never reads the words. */
  running: boolean;
  /** Why «Встановити» and «Скасувати» are refused on this device (`SlotView.refused`); absent while they work. */
  refused?: string | undefined;
  /** «Встановити» is locked for want of a key that is not stored (`SlotView.locked`): its icon is a lock and `refused` names the key. */
  locked?: true | undefined;
}

/** What the status row of a model's page is built from. */
export interface StatusRowInput {
  /** What is on this PC (`installedStatus`); null when nothing of it is. */
  installed: InstalledStatus | null;
  /** The not-installed side: what a download takes, how it goes, what the slot does. */
  fetch: StatusFetch;
  /** «Видалити» is offered: the PC, and the model has something the studio may delete. */
  removable: boolean;
  /** Why «Видалити» cannot work now; null when it can. */
  blocked: string | null;
}

/** The status row as it is drawn: one state, its words and the buttons it carries. */
export interface StatusRowView {
  /** `absent` («Не встановлено»), `running` («Завантаження», its progress and «Скасувати»), `installed` («Встановлено»). */
  state: 'absent' | 'running' | 'installed';
  /** The first word of the row. */
  lead: string;
  /** The size: on disk while installed, to fetch otherwise; '' when unknown. */
  size: string;
  /** The progress of a running download («42%», «у черзі»), the failure of an absent one («не вдалося»), else null. */
  word: string | null;
  hint: string | undefined;
  /** «Відкрити теку». */
  folder: boolean;
  /** «Встановити». */
  install: boolean;
  /** «Скасувати». */
  cancel: boolean;
  /** «Видалити» (at the row's end; with `blocked` it reads in the tertiary tone and takes no press). */
  remove: boolean;
  blocked: string | null;
  /** Why «Встановити» and «Скасувати» are refused on this device (the right «Моделі» is off): they stay, dimmed, with this tooltip; null while they work. */
  refused: string | null;
  /** «Встановити» wears a lock: the download needs a key that is not stored (`refused` is the tooltip's second line). */
  locked: boolean;
}

/**
 * The status row of a model's page in the state the model is in: the row stands in every state at the same place under the card, so a
 * state change fills what was there. A download on its way (`running`) says its progress and offers «Скасувати» (no «Видалити»: the files are changing);
 * else what is on disk makes it `installed` (✓ «Встановлено», the size, «Відкрити теку», «Видалити»); else it is `absent` («Не встановлено», the size to fetch,
 * «Встановити»), which keeps «Видалити» for a model whose own weights are partly here. A phone's slot has no button, so its row has none.
 */
export function statusRow(input: StatusRowInput): StatusRowView {
  const { installed, fetch, removable, blocked } = input;
  const { running } = fetch;
  const remove = removable && !running;
  const base = {
    remove,
    blocked: remove ? blocked : null,
    refused: fetch.refused ?? null,
    locked: fetch.locked === true,
  };
  if (installed !== null && !running) {
    return {
      ...base,
      state: 'installed',
      lead: w().common.installed,
      size: installed.size,
      word: null,
      hint: undefined,
      folder: installed.folder,
      install: false,
      cancel: false,
    };
  }
  return {
    ...base,
    state: running ? 'running' : 'absent',
    lead: running
      ? w().web.shared.lib.hubInstalled.downloading
      : w().web.shared.lib.engineWords.notInstalled,
    size: fetch.size,
    word: fetch.word,
    hint: fetch.hint,
    folder: false,
    install: !running && fetch.action === 'download',
    cancel: running && fetch.action === 'cancel',
  };
}

/** The files of a repo that are here: the file's path in the repo → its name on this PC (what the catalog's `delete` takes). */
export function filesHere(files: readonly HubFileHere[]): Map<string, string> {
  return new Map(
    files.flatMap((file) =>
      file.state.state === 'present' ? [[file.path, file.state.name] as const] : [],
    ),
  );
}

/** What the files of a repo that are here take on disk. */
export const bytesHere = (files: readonly HubFileHere[]): number =>
  files.reduce((sum, file) => sum + (file.state.state === 'present' ? file.bytes : 0), 0);

/**
 * Splits the file groups of a model page into the files that are here (`action === 'installed'`) and the rest, each in the studio's order;
 * a group left with no file on its side is dropped from it.
 */
export function splitHere<G extends { files: readonly { action: string | null }[] }>(
  groups: readonly G[],
): { here: G[]; rest: G[] } {
  const side = (here: boolean): G[] =>
    groups
      .map((group) => ({
        ...group,
        files: group.files.filter((file) => (file.action === 'installed') === here),
      }))
      .filter((group) => group.files.length > 0);
  return { here: side(true), rest: side(false) };
}

/**
 * The status row as a device draws it: a device that is not this PC (`phone`) has no press in an `absent` row (no «Встановити»), so the row would only repeat the size
 * the card already shows; it is not drawn there. Every other row stays, in its place, in every state.
 */
export function drawnRow(row: StatusRowView | null, phone: boolean): StatusRowView | null {
  return row !== null && phone && row.state === 'absent' && !row.install && !row.remove
    ? null
    : row;
}
