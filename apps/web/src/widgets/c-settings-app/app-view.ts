import { PRODUCT_NAME } from '@onart/contracts';

import { pathReasonLine } from '../../entities/settings/index.ts';
import { projectCount } from '../../entities/gallery-move/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { samePath } from '../../shared/lib/index.ts';

import type { ShellDataFolderAnswer } from '../../shared/lib/index.ts';
import type { DataFolderRefusalReason, DataFolderVerdict } from '@onart/contracts';

/** What a folder the server found acceptable holds, as the confirm line needs it. */
export type DataContents =
  { readonly kind: 'empty' } | { readonly kind: 'onart'; readonly projects: number };

/**
 * Where the data-folder row is: nothing happened, the server is judging, the server refused (`text` is the line),
 * the folder is fine and waits for the user's «Відкрити», the studio is opening it, or the shell did nothing.
 */
export type DataPhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'refused'; readonly text: string }
  | {
      readonly kind: 'confirm';
      /** The folder as the server resolved it: the field shows it, the shell is asked for exactly this, and the same text is not judged twice. */
      readonly path: string;
      readonly contents: DataContents;
    }
  | { readonly kind: 'applying' }
  | { readonly kind: 'failed'; readonly text: string };

/** The line area under the data-folder row, one state at a time. */
export type DataNote =
  | { readonly kind: 'empty' }
  | { readonly kind: 'facts'; readonly parts: readonly string[] }
  | { readonly kind: 'status'; readonly text: string }
  | { readonly kind: 'refusal'; readonly text: string }
  | {
      readonly kind: 'confirm';
      /** The label of the confirming button: «Відкрити (3 проєкти)», «Відкрити порожню» or plain «Відкрити». */
      readonly open: string;
      /** The queue has jobs: the button is disabled and «Черга не порожня» stands beside it. */
      readonly busy: boolean;
    };

/**
 *
 */
/** The line a call the studio did not answer leaves. */
const silent = (): string => w().common.backendSilent;

/** The reasons only the data-folder judge gives (`settings.dataFolderCheck`); the path reasons are shared with «Теки». */
const dataReasons = (): Readonly<Partial<Record<DataFolderRefusalReason, string>>> => {
  const text = w().web.widgets.cSettingsApp.dataFolder;
  return {
    same: text.same,
    'not-writable': text.notWritable,
    'in-use': text.inUse,
    'database-newer': text.databaseNewer(PRODUCT_NAME),
    unreadable: text.unreadable,
    foreign: text.foreign,
    anonymous: text.anonymous,
  };
};

/** One typed refusal of a folder as a Ukrainian line; never the studio's English text. */
export function refusalLine(
  reason: DataFolderRefusalReason,
  what: string | undefined,
  typed: string,
): string {
  return (
    dataReasons()[reason] ??
    pathReasonLine(reason, what, typed) ??
    w().web.widgets.cSettingsApp.dataFolder.notFit
  );
}

/** The phase a verdict of `settings.dataFolderCheck` leads to; `typed` is what the user wrote (the drive letter in «Диск C: системний»). */
export function phaseOfVerdict(verdict: DataFolderVerdict, typed: string): DataPhase {
  if (!verdict.ok) {
    return { kind: 'refused', text: refusalLine(verdict.reason, verdict.what, typed) };
  }
  return {
    kind: 'confirm',
    path: verdict.path,
    contents:
      verdict.kind === 'onart' ? { kind: 'onart', projects: verdict.projects } : { kind: 'empty' },
  };
}

/** The phase after the shell's `setDataFolder` answered no: why nothing changed. */
export function phaseOfFailure(
  answer: Extract<ShellDataFolderAnswer, { ok: false }>,
  typed: string,
): DataPhase {
  const text = w().web.widgets.cSettingsApp.dataFolder;
  switch (answer.reason) {
    case 'busy':
      return { kind: 'failed', text: text.busy };
    case 'unavailable':
      return { kind: 'failed', text: text.setAtStart };
    case 'refused':
      return {
        kind: 'failed',
        text: answer.why === undefined ? text.notFit : refusalLine(answer.why, undefined, typed),
      };
    default:
      return { kind: 'failed', text: text.notChanged };
  }
}

/** The confirming button's label: what the folder holds is in the label, so the question needs no sentence of its own. */
export function openLabel(contents: DataContents): string {
  const text = w().web.widgets.cSettingsApp.dataFolder;
  if (contents.kind === 'empty') {
    return text.openEmpty;
  }
  return contents.projects === 0 ? text.open : text.openWith(projectCount(contents.projects));
}

/**
 * The note under the row for a phase: «Задано під час запуску» when the run takes no pointer (a dev run, `--data-dir`),
 * «Перевірка…» and «Відкриття…» while a call runs, a refusal, or the confirm in ONE line
 * «[Відкрити (3 проєкти)] [Скасувати]» (the folder is in the field above, not repeated).
 * `queueBusy` disables the button. Idle is an empty line, kept so nothing shifts.
 */
export function dataNote(changeable: boolean, phase: DataPhase, queueBusy = false): DataNote {
  switch (phase.kind) {
    case 'checking':
      return { kind: 'status', text: w().web.widgets.cSettingsApp.dataFolder.checking };
    case 'applying':
      return { kind: 'status', text: w().web.widgets.cSettingsApp.dataFolder.opening };
    case 'refused':
    case 'failed':
      return { kind: 'refusal', text: phase.text };
    case 'confirm':
      return {
        kind: 'confirm',
        open: openLabel(phase.contents),
        busy: queueBusy,
      };
    case 'idle':
      return changeable
        ? { kind: 'empty' }
        : { kind: 'facts', parts: [w().web.shared.lib.lanWords.pinned] };
  }
}

/** The line a call that did not reach the studio leaves. */
export const studioDown = silent;

/** What a check of the typed text does: nothing (a call runs or the same text waits for the user's answer), take the field back, or ask the server. */
export type CheckStep = 'skip' | 'revert' | 'ask';

/**
 * Decides a check before any call: a folder that cannot change or a call in flight skips it; an empty text or the folder
 * in use goes back to the folder in use; the text the confirm already waits on is not judged twice.
 */
export function checkStep(
  row: { readonly changeable: boolean; readonly busy: boolean; readonly path: string },
  text: string,
  phase: DataPhase,
): CheckStep {
  if (!row.changeable || row.busy) {
    return 'skip';
  }
  if (text === '' || samePath(text, row.path)) {
    return 'revert';
  }
  return phase.kind === 'confirm' && samePath(text, phase.path) ? 'skip' : 'ask';
}

/** The first run's root row: its label. */
export const rootTitle = (): string => w().web.widgets.cSettingsApp.root.title(PRODUCT_NAME);

/** Why the root row's «Змінити» is refused once the studio holds frames: a change leaves them in the old folder, out of sight. */
export const rootHoldsFrames = (): string => w().web.widgets.cSettingsApp.root.holdsFrames;

/** Whether the studio already holds a frame (the projects' counts, `projects.list`): the root then changes only in «Застосунок». */
export const studioHoldsFrames = (projects: readonly { readonly frames: number }[]): boolean =>
  projects.some((project) => project.frames > 0);

/** What the root row's label line says: its own note (a check, a refusal), else the free room on its drive. */
export function rootNote(note: DataNote, free: string | null): DataNote {
  return note.kind === 'empty' && free !== null ? { kind: 'facts', parts: [free] } : note;
}
