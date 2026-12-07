import { PRODUCT_NAME } from '@onart/contracts';

import {
  failedView,
  isCancellable,
  progressLine,
  progressValue,
  projectCount,
} from '../../entities/gallery-move/index.ts';

import { w } from '../../shared/i18n/index.ts';
import { comparablePath, formatGb, freeRoomLabel } from '../../shared/lib/index.ts';

import type { AnyMoveStatus } from '../../entities/gallery-move/index.ts';
import type { Project } from '@onart/contracts';

/** What is known of a folder's weight and of the room on its drive; null where the studio cannot say yet. */
export interface FolderRoom {
  /** What lies in the folder in force, in bytes. */
  bytes: number | null;
  /** Free bytes on the drive of the new folder. */
  free: number | null;
}

const t = () => w().web.widgets.cSettingsFolders;

/**
 * What the folder ask says of the old folder: «У старій теці 3,9GB» once the size is known, else «У старій теці 3 проєкти» with the
 * count of projects that lie there (the gallery's), else «У старій теці є файли».
 */
const oldFolderLine = (room: FolderRoom, projects: number | null): string => {
  if (room.bytes !== null) {
    return t().inOld(formatGb(room.bytes));
  }
  return projects === null ? t().inOldBare : t().inOld(projectCount(projects));
};

/** The free room beside the ask: «Вільно 120GB», or null when it is not known. */
export const freeLabel = (room: FolderRoom): string | null => freeRoomLabel(room.free);

/**
 * The folders of the section, in the order the rows are drawn: the gallery, the models, the engine, and the Onart folder (`root`) that
 * holds the models and the engines, whose row stands for the two while they lie in one folder.
 */
export type FolderKey = 'gallery' | 'models' | 'engine' | 'root';

/** Every key, in the order the rows are drawn; they carry no words, so reading them follows no language. */
export const FOLDER_KEYS: readonly FolderKey[] = ['gallery', 'models', 'engine', 'root'];

/** The rows a page asks for when it names none: the three folders, each on a row of its own. */
export const OWN_FOLDER_KEYS: readonly FolderKey[] = ['gallery', 'models', 'engine'];

/**
 * The keys that are drawn of the keys a page asks for: with the Onart folder in one folder (`rooted`) its row stands for the models'
 * and the engine's, which stay on rows of their own only while they lie in different folders.
 */
export const shownKeys = (asked: readonly FolderKey[], rooted: boolean): readonly FolderKey[] =>
  asked.filter((key) =>
    key === 'root' ? rooted : !rooted || (key !== 'models' && key !== 'engine'),
  );

/** One row's fixed words: the label and the purpose the app's folder dialog is opened for (`shellBridge().pickFolder`). */
export interface FolderSpec {
  key: FolderKey;
  label: string;
}

/** The rows: gallery, models, engine, and the Onart folder (the label the first run's root row has, the one word of it). */
export const folderSpecs = (): readonly FolderSpec[] => [
  { key: 'gallery', label: t().label.gallery },
  { key: 'models', label: t().label.models },
  { key: 'engine', label: t().label.engine },
  { key: 'root', label: w().web.widgets.cSettingsApp.root.title(PRODUCT_NAME) },
];

/** Whether `path` is `folder` or lies in it. */
function within(path: string, folder: string): boolean {
  const [inner, outer] = [comparablePath(path), comparablePath(folder).replace(/\\$/, '')];
  return inner === outer || inner.startsWith(`${outer}\\`);
}

/** How many projects keep their frames in the gallery folder: the ones a move of it would take along. */
export function projectsIn(projects: readonly Project[], gallery: string): number {
  return projects.filter((project) => within(project.outputRoot.win, gallery)).length;
}

/** The states that sit under the value, inside the row (the rest sit on the label line). */
export const belowKinds: ReadonlySet<Notes['kind']> = new Set(['choice', 'moving', 'failed']);

/** What the fact area under a row shows; the first one that applies (see {@link notesOf}). */
export type Notes =
  /** Nothing to say (a folder changed, or one moved, is in force at once), or short facts. */
  | { kind: 'facts'; parts: string[] }
  /** Why the studio refused the typed folder; it keeps the text. */
  | { kind: 'refusal'; text: string }
  /** A folder commit asks once while the old folder holds files: «У старій теці 3,9GB» and «Почати з порожньої» or «Перенести». */
  | { kind: 'choice'; left: string; busy: boolean }
  /** The copy runs: a bar (`null`: it does not say how far), the line («Перенесення | 1,1 з 3,9GB | 28%») and «Зупинити» while the folder in force has not switched. */
  | {
      kind: 'moving';
      value: number | null;
      label: string;
      figures: string[];
      cancellable: boolean;
    }
  /** The move broke: why, and the same pair again (not while the queue has jobs). A stop leaves no such row. */
  | { kind: 'failed'; reason: string; busy: boolean };

/** What {@link notesOf} reads. */
export interface NotesInput {
  /** The line under the row from a refused call, or null. */
  refusal: string | null;
  /** The choice waiting for the user on this row, or null. */
  choice: { projects: number | null } | null;
  /** The weight of the folder in force and the room on the new drive, as far as they are known. */
  room: FolderRoom;
  /** What the row says at rest: the weight of the folder and the room on its drive (`restFacts`). */
  rest: string[];
  /** The queue has jobs running or waiting. */
  busy: boolean;
  /** The state of this folder's move (`idle` for a row whose folder did not move). */
  move: AnyMoveStatus;
}

/**
 * The fact area under a row, one state at a time: a running move, then the choice, a refusal, a move that broke. Everything else is a
 * row at rest, which says what lies in its folder and the room on its drive (`rest`): a move that was stopped or finished leaves
 * nothing of its own, only a gallery whose default folder could not be saved says so.
 */
export function notesOf(input: NotesInput): Notes {
  const { refusal, move } = input;
  if (move.state === 'moving') {
    const line = progressLine(move);
    return {
      kind: 'moving',
      value: progressValue(move),
      label: line.label,
      figures: line.figures,
      cancellable: isCancellable(move),
    };
  }
  if (input.choice !== null) {
    return {
      kind: 'choice',
      left: oldFolderLine(input.room, input.choice.projects),
      busy: input.busy,
    };
  }
  if (refusal !== null) {
    return { kind: 'refusal', text: refusal };
  }
  if (move.state === 'failed' && !failedView(move).stopped) {
    return { kind: 'failed', reason: failedView(move).reason, busy: input.busy };
  }
  if (move.state === 'done' && move.defaultNotSaved === true) {
    return { kind: 'facts', parts: [t().defaultKept] };
  }
  return { kind: 'facts', parts: input.rest };
}
