import { fakeSettingsStudio, shareSettings } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type {
  AppShellBridge,
  ShellAutostart,
  ShellDataFolder,
  ShellDataFolderAnswer,
} from '../shared/lib/index.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type { DataFolderVerdict } from '@onart/contracts';

/** A studio that also answers `settings.dataFolderCheck`, for tests of the «Застосунок» section. */
export interface AppStudio extends SettingsStudio {
  /** The path of every `settings.dataFolderCheck`, in order; a root's is written `root:<path>`. */
  checks: string[];
  /** The verdict for a path (the exact text the page sent); an unlisted one is an empty folder. */
  verdicts: Map<string, DataFolderVerdict>;
  /** Makes the next `settings.dataFolderCheck` fail as an unreachable studio does (once). */
  failNextCheck: () => void;
  /** Changes the queue in `system.status` and sends `queue.status`. */
  setQueue: (patch: { running?: string | null; queued?: number; waitingGpu?: number }) => void;
}

/** What {@link answerDataFolderChecks} gives a test: the calls it saw and the verdicts it answers with. */
export type DataFolderChecks = Pick<AppStudio, 'checks' | 'verdicts' | 'failNextCheck'>;

/**
 * Grafts `settings.dataFolderCheck` onto the client of any settings studio: a verdict from `verdicts`, else an empty folder (a root's
 * verdict names its `data` folder), and every call recorded.
 */
export function answerDataFolderChecks(studio: SettingsStudio): DataFolderChecks {
  const feed = studio.gallery.studio;
  let failing = false;
  const answers: DataFolderChecks = {
    checks: [],
    verdicts: new Map(),
    failNextCheck: () => {
      failing = true;
    },
  };
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  const dataFolderCheck = ({ path, root }: { path: string; root?: boolean }) => {
    answers.checks.push(root === true ? `root:${path}` : path);
    if (failing) {
      failing = false;
      return Promise.reject(new Error('studio unreachable'));
    }
    // a root is judged as its data folder, which the verdict names
    const judged = root === true ? `${path}\\data` : path;
    return Promise.resolve(
      answers.verdicts.get(path) ??
        ({ ok: true, kind: 'empty', path: judged } satisfies DataFolderVerdict),
    );
  };
  feed.client = {
    ...client,
    settings: { ...client.settings, dataFolderCheck },
  } as unknown as StudioClient;
  return answers;
}

/** `fakeSettingsStudio` plus `settings.dataFolderCheck`: a verdict from `verdicts`, else an empty folder, and the call recorded. */
export function fakeAppStudio(): AppStudio {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  let eventId = 900;
  const studio: AppStudio = {
    ...base,
    ...answerDataFolderChecks(base),
    setQueue: (patch) => {
      const queue = { ...feed.status.queue, ...patch } as typeof feed.status.queue;
      feed.status = { ...feed.status, queue };
      eventId += 1;
      feed.emit({ id: eventId, type: 'queue.status', at: '2026-10-17T10:00:00.000Z', data: queue });
    },
  };
  shareSettings(studio, base);
  return studio;
}

/** The shell's side of the bridge as a test drives it: what it answers, and what the page asked. */
export interface FakeShell {
  /** What `getDataFolder` answers. */
  dataFolder: ShellDataFolder;
  /** What Windows has: `getAutostart` reads it, `setAutostart` writes it (unless `refuseAutostart`). */
  autostart: ShellAutostart;
  /** The next `pickFolder` answers with these in order; none left is a cancelled dialog. */
  picks: (string | null)[];
  /** The purpose of every `pickFolder`. */
  asked: string[];
  /** The path of every `setDataFolder`. */
  moves: string[];
  /** What `setDataFolder` answers. */
  moveAnswer: ShellDataFolderAnswer;
  /** The value of every `setAutostart`. */
  writes: boolean[];
  /** A write that Windows does not take: the switch reads back unchanged. */
  refuseAutostart: boolean;
  /** `setAutostart` throws. */
  breakAutostart: boolean;
  /** How many times `getAutostart` was called. */
  reads: () => number;
}

/**
 * Exposes `window.onartShell` with the whole bridge of a shell that has the program's settings (the frame calls do nothing).
 * The page reads it at the moment of use; remove it with `Reflect.deleteProperty(window, 'onartShell')`.
 */
export function installShell(init: Partial<FakeShell> = {}): FakeShell {
  let reads = 0;
  const shell: FakeShell = {
    dataFolder: { path: 'E:\\MyStudio\\data', changeable: true, root: 'E:\\MyStudio' },
    autostart: { available: true, enabled: false },
    picks: [],
    asked: [],
    moves: [],
    moveAnswer: { ok: true },
    writes: [],
    refuseAutostart: false,
    breakAutostart: false,
    reads: () => reads,
    ...init,
  };
  const bridge: AppShellBridge = {
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: (purpose) => {
      shell.asked.push(purpose);
      return Promise.resolve(shell.picks.shift() ?? null);
    },
    getAutostart: () => {
      reads += 1;
      return Promise.resolve({ ...shell.autostart });
    },
    setAutostart: (on) => {
      shell.writes.push(on);
      if (shell.breakAutostart) {
        return Promise.reject(new Error('ipc failed'));
      }
      if (!shell.refuseAutostart && shell.autostart.available) {
        shell.autostart = { ...shell.autostart, enabled: on };
      }
      return Promise.resolve({ ...shell.autostart });
    },
    getDataFolder: () => Promise.resolve({ ...shell.dataFolder }),
    setDataFolder: (path) => {
      shell.moves.push(path);
      if (shell.moveAnswer.ok) {
        // the shell now runs with the folder it was given
        shell.dataFolder = { ...shell.dataFolder, path, root: null };
      }
      return Promise.resolve(shell.moveAnswer);
    },
  };
  Reflect.set(window, 'onartShell', bridge);
  return shell;
}
