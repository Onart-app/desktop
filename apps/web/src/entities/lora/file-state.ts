import { w } from '../../shared/i18n/index.ts';
import {
  INSTALLED_SLOT,
  NO_SLOT,
  repoDownloadWord,
  repoRunSlot,
  formatFileSize,
  hubFileSlot,
} from '../../shared/lib/index.ts';

import type { SlotContext, SlotView } from '../../shared/lib/index.ts';
import type { HubFile, HubRepo } from '@onart/contracts';

export type { SlotContext, SlotView } from '../../shared/lib/index.ts';

/**
 * The slot of one file (`hubFileSlot`): present → the white check; downloading → «42%» and ×; queued → «у черзі» and ×; missing →
 * the download icon «Завантажити (295MB)», after a failure with «не вдалося» in the word slot; a file the header says
 * does not fit has the icon too, with «не підходить» beside it (a guess from tensor names does not forbid a download). A phone gets the check alone.
 */
export function fileSlot(repo: string, file: HubFile, ctx: SlotContext): SlotView {
  return hubFileSlot(repo, file, false, ctx);
}

/**
 * The slot of a row of the list. A repo with one known file acts on it; a repo with several files (or whose files are not
 * known yet) has no button, because the detail holds them: it shows the check once some file is here and the word of a file in
 * flight («42%», «у черзі»).
 */
export function repoSlot(repo: HubRepo, ctx: SlotContext): SlotView {
  const files = repo.files ?? [];
  const only = files.length === 1 ? files[0] : undefined;
  // the row says the studio's figure for the repo (`download`), the one «Завантаження» says, never one file's own percent
  return repoRunSlot(
    only === undefined
      ? severalFilesSlot(repo, files, ctx)
      : fileSlot(repo.repo, only, { ...ctx, needsKey: repo.needsKey, keyLocked: repo.keyLocked }),
    repoDownloadWord(repo.download),
  );
}

/** The slot of a repo of several files, or whose files are not known yet: the word of a file in flight, else the check once some file is here. */
function severalFilesSlot(repo: HubRepo, files: readonly HubFile[], ctx: SlotContext): SlotView {
  const moving = files
    .map((file) => fileSlot(repo.repo, file, { ...ctx, phone: true }))
    .find((slot) => slot.word !== null);
  if (moving !== undefined) {
    return { ...NO_SLOT, word: moving.word, running: true };
  }
  return repo.installed ? INSTALLED_SLOT : NO_SLOT;
}

/** The size column of a row: the one file's size once the studio has read the repo (a file of the user's own: its size), else empty. */
export function rowSize(repo: HubRepo): string {
  if (repo.local !== undefined) {
    return formatFileSize(repo.local.sizeBytes);
  }
  const only = repo.files?.length === 1 ? repo.files[0] : undefined;
  return only === undefined ? '' : formatFileSize(only.bytes);
}

/** A file of the detail: its slot, and the word to show — the slot's, else why the file does not fit or that it was not checked. */
export interface DetailFile {
  file: HubFile;
  slot: SlotView;
  word: string | null;
  /** The hover, one Ukrainian line: the slot's, else why the word is there (`HubFile.reason` is the studio's English, never shown). */
  title: string | undefined;
  size: string;
}

/** What the note of a file says on hover, by its verdict; a file nobody has looked at has no hint. */
const noteHints = (): Readonly<Record<HubFile['compatibility'], string | undefined>> => {
  const t = w().web.entities.lora.fileState;
  return {
    compatible: undefined,
    incompatible: t.incompatible,
    unknown: t.unknown,
    unchecked: undefined,
  };
};

/** The rows of the detail's «Файли», in the order the studio lists them. */
export function detailFiles(
  repo: string,
  files: readonly HubFile[],
  ctx: SlotContext,
): DetailFile[] {
  return files.map((file) => {
    const slot = fileSlot(repo, file, ctx);
    const present = file.state.state === 'present';
    const note =
      present || slot.word !== null
        ? null
        : file.compatibility === 'incompatible'
          ? w().web.entities.lora.fileState.incompatibleWord
          : file.compatibility === 'compatible'
            ? null
            : w().web.entities.lora.fileState.uncheckedWord;
    return {
      file,
      slot,
      word: slot.word ?? note,
      title: slot.title ?? (note === null ? undefined : noteHints()[file.compatibility]),
      size: formatFileSize(file.bytes),
    };
  });
}
