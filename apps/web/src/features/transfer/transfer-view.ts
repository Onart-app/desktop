import { sumBytes } from '../../entities/storage/index.ts';
import { f, w } from '../../shared/i18n/index.ts';
import {
  errorCode,
  errorReason,
  percentOfBytes,
  refusalLineToast,
} from '../../shared/lib/index.ts';

import type {
  TransferGalleryContents,
  TransferGalleryPreview,
  TransferSettingsPreview,
  TransferStatus,
  TransferWorkspace,
} from '@onart/contracts';

/** What a row says under its title besides its facts: nothing, how far a running act is, or how the last one ended. */
export type TransferLine =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'progress';
      readonly value: number | null;
      readonly step: string;
      readonly figures: string;
      readonly percent: string;
    }
  | { readonly kind: 'done'; readonly text: string; readonly file?: string }
  | { readonly kind: 'failed'; readonly text: string };

const words = () => w().web.features.transfer;

/** The gallery row's facts: its workspaces, frames and weight; empty until the studio has told them. */
export function galleryFacts(contents: TransferGalleryContents | undefined): string[] {
  if (contents === undefined || contents.workspaces.length === 0) {
    return [];
  }
  const frames = contents.workspaces.reduce((sum, one) => sum + one.frames, 0);
  return [
    words().gallery.workspaces(contents.workspaces.length),
    words().gallery.frames(frames),
    f().gb(sumBytes(contents.workspaces)),
  ];
}

/** How far a running act is, as every progress says it: whole percents that reach 100 only when all has come; empty while the total is not known. */
const percentLine = (done: number, total: number): string =>
  total === 0 ? '' : f().percent(percentOfBytes(done, total));

/** The gallery row's line from where the studio's export or import stands. */
export function galleryLine(status: TransferStatus | undefined): TransferLine {
  if (status === undefined || status.state === 'idle') {
    return { kind: 'none' };
  }
  if (status.state === 'running') {
    const value = status.bytes === 0 ? null : status.bytesDone / status.bytes;
    return {
      kind: 'progress',
      value,
      step: words().progress[status.act],
      figures: words().progress.bytes(f().gb(status.bytesDone), f().gb(status.bytes)),
      percent: percentLine(status.bytesDone, status.bytes),
    };
  }
  if (status.state === 'failed') {
    return { kind: 'failed', text: words().failed[status.cause] };
  }
  const text =
    status.act === 'export'
      ? words().done.exported(f().gb(status.bytes), status.file.win)
      : words().done.imported(status.frames, status.workspaces);
  return {
    kind: 'done',
    text: status.skipped > 0 ? `${text}. ${words().done.skipped(status.skipped)}` : text,
  };
}

/** One of the two kinds that move, as its cell draws it: what it holds, how its last or running act stands and why its acts wait. */
export interface TransferCell {
  readonly key: 'settings' | 'gallery';
  readonly testId: string;
  readonly title: string;
  /** What it holds at rest, as short facts. */
  readonly facts: readonly string[];
  readonly line: TransferLine;
  /** An act of this kind runs: «Зупинити» stands in place of its two acts. */
  readonly running: boolean;
  /** Why its acts cannot start now, or null. */
  readonly blocked: string | null;
}

/** What the two kinds are now, from the studio's answers. */
export interface TransferState {
  readonly settingsLine: TransferLine;
  readonly galleryFacts: readonly string[];
  readonly galleryLine: TransferLine;
  /** The gallery's act runs. */
  readonly running: boolean;
  /** Why the gallery's acts cannot start (a folder move), or null. */
  readonly blocked: string | null;
}

/** The two cells «Налаштування» and «Галерея»: while one act runs the other cell's acts wait, and say why (one job at a time). */
export function cellsOf(state: TransferState): [TransferCell, TransferCell] {
  const table = words();
  return [
    {
      key: 'settings',
      testId: 'transfer-settings',
      title: table.settings.title,
      facts: [table.settings.sub],
      line: state.settingsLine,
      running: false,
      blocked: state.running ? table.refused.running : null,
    },
    {
      key: 'gallery',
      testId: 'transfer-gallery',
      title: table.gallery.title,
      facts: state.galleryFacts.length > 0 ? state.galleryFacts : [table.ask.galleryHint],
      line: state.galleryLine,
      running: state.running,
      blocked: state.blocked,
    },
  ];
}

/** The settings export's line: how big the file is and where it went. */
export const settingsSavedLine = (bytes: number, file: string): TransferLine => ({
  kind: 'done',
  text: words().done.exported(f().mb(bytes), file),
});

/** The toast for a refused call: the studio's typed reason in words, a file that is not ours, or the shared line for a studio that did not answer. */
export function refusalOf(error: unknown): { text: string; failed: boolean } {
  const table = words().refused;
  const notOurs = errorCode(error) === 'INVALID_INPUT' && errorReason(error) === 'format';
  return refusalLineToast(error, {
    codes: notOurs ? { INVALID_INPUT: table.format } : {},
    reasons: table,
  });
}

/** The name of a settings section; the stored key itself for one the words do not know. */
const sectionName = (key: string): string =>
  Object.hasOwn(words().sections, key) ? (Reflect.get(words().sections, key) as string) : key;

/** The name of a saved library; its table for one the words do not know. */
const libraryName = (key: string): string =>
  Object.hasOwn(words().libraries, key) ? (Reflect.get(words().libraries, key) as string) : key;

/** One line of a settings import's confirm: what it is and what the file does to it. */
export interface ImportRow {
  readonly key: string;
  readonly title: string;
  readonly hint: string;
  /** The sections that change, under the first row. */
  readonly names: readonly string[];
}

/** The rows of a settings import's confirm: the settings that are replaced (with the sections named) and each library the file holds. */
export function settingsImportRows(preview: TransferSettingsPreview): ImportRow[] {
  const ask = words().ask;
  const replaced: ImportRow = {
    key: 'settings',
    title: ask.replaces,
    hint: preview.changes.length === 0 ? ask.replacesNothing : ask.replacesHint,
    names: preview.changes.map(sectionName),
  };
  const libraries = preview.libraries
    .filter((one) => one.inFile > 0)
    .map((one) => ({
      key: one.library,
      title: libraryName(one.library),
      hint: ask.libraryCount(one.inFile, one.added),
      names: [],
    }));
  return [replaced, ...libraries];
}

/** The foot of a gallery export's ask: how many workspaces are ticked, their frames and weight; `null` while none is ticked. */
export function exportFoot(
  all: readonly TransferWorkspace[],
  ticked: ReadonlySet<string>,
): string[] | null {
  const chosen = all.filter((one) => ticked.has(one.id));
  if (chosen.length === 0) {
    return null;
  }
  return [
    words().ask.chosen(chosen.length, all.length),
    words().gallery.frames(chosen.reduce((sum, one) => sum + one.frames, 0)),
    f().gb(sumBytes(chosen)),
  ];
}

/** The foot of a gallery import's ask: the room the ticked workspaces need on the gallery's drive and what is free; `short` when it will not fit. */
export function importFoot(
  preview: TransferGalleryPreview,
  ticked: ReadonlySet<string>,
): { parts: string[]; short: boolean } | null {
  const chosen = preview.workspaces.filter((one) => ticked.has(one.id));
  if (chosen.length === 0) {
    return null;
  }
  const need = sumBytes(chosen);
  const short = preview.freeBytes !== null && preview.freeBytes < need;
  return {
    short,
    parts: short
      ? [words().ask.short(preview.drive)]
      : [
          words().ask.needs(preview.drive, f().gb(need)),
          ...(preview.freeBytes === null ? [] : [words().ask.free(f().gb(preview.freeBytes))]),
        ],
  };
}
