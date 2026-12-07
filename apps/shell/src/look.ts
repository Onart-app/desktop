/**
 * The window's look: its language and its theme, each a pick or «Як у системі». The shell owns it for its window, as it owns the zoom:
 * kept in `<data>/shell/look.json` through the data folder's files port, read before the tray or any page is built (so even a failed
 * start speaks the window's language), applied to the shell's own words and ground, pushed to the page, and answered to the page
 * synchronously at load (the `<head>` script paints the theme before the first frame). Everything goes through ports.
 */
import { dirname, join } from 'node:path';

import { LookSchema } from '@onart/contracts/light';
import { resolve } from '@onart/i18n';

import { LOOK_CHANNEL } from './bridge.ts';
import { errorText } from './shell-log.ts';
import { setShellDark } from './shell-look.ts';
import { setShellLanguage } from './speech.ts';
import { WINDOW_BACKGROUND, WINDOW_BACKGROUND_LIGHT } from './window-controls.ts';

import type { LookPick, LookState } from './bridge.ts';
import type { DataFolderFilesPort, ShellWindow, ThemePort } from './ports.ts';
import type { ShellLog } from './shell-log.ts';
import type { Language } from '@onart/i18n';

/** The file that remembers the look. */
export const lookFile = (dataDir: string): string => join(dataDir, 'shell', 'look.json');

/** The studio's database: a data folder that holds it was used before this look existed. */
const STUDIO_DATABASE = 'studio.db';

/** The look a stored text holds; undefined for a text that is not a whole look (the defaults then apply and are written again). */
const storedLook = (text: string | undefined): LookPick | undefined => {
  if (text === undefined) return undefined;
  try {
    const parsed = LookSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    // A file that is not JSON is a look that was never set.
    return undefined;
  }
};

/**
 * The look of a window that never chose: an agent's instance starts Ukrainian and dark (every check that finds a Ukrainian word
 * holds); a data folder that already held the studio keeps what the window showed (Ukrainian, the system's theme); any other
 * window follows the system in both.
 */
export const firstLook = (kind: {
  readonly instance: boolean;
  readonly usedBefore: boolean;
}): LookPick => {
  if (kind.instance) return { language: 'uk', theme: 'dark' };
  return kind.usedBefore
    ? { language: 'uk', theme: 'system' }
    : { language: 'system', theme: 'system' };
};

/** The language the look speaks over the system's list. */
const spokenLanguage = (look: LookPick, languages: readonly string[]): Language =>
  look.language === 'system' ? resolve(languages) : look.language;

/** Whether the look draws dark, given whether the system's apps are dark. */
const lookIsDark = (look: LookPick, systemDark: boolean): boolean =>
  look.theme === 'system' ? systemDark : look.theme === 'dark';

/** The colour behind a page of the look before it paints. */
export const lookBackground = (dark: boolean): string =>
  dark ? WINDOW_BACKGROUND : WINDOW_BACKGROUND_LIGHT;

/** The window's look as the bridge and the shell's pages read it. */
export interface ShellLook {
  /** The look now, with what the system gives. */
  state(): LookState;
  /** Whether the window draws dark now. */
  dark(): boolean;
  /** Picks the look: it is written first, then the shell speaks it from the next menu or page, the window's ground follows and the page is told. Answers the look in force, or undefined when it could not be kept (nothing changes then). */
  set(look: LookPick): Promise<LookState | undefined>;
  /** Tells the page of `window` every change of the look from now on, and keeps the window's ground in step (the window is made with the right ground, and the page reads the look itself at load). */
  attach(window: ShellWindow): void;
}

/** What the look is made from. */
export interface ShellLookDeps {
  readonly files: DataFolderFilesPort;
  readonly log: ShellLog;
  readonly theme: ThemePort;
  /** The absolute data dir; the file lives below its `shell` folder. */
  readonly dataDir: string;
  /** An agent's app instance: a fresh one starts Ukrainian and dark. */
  readonly instance: boolean;
}

/** Reads the look kept for the window, or decides the first one by what the data folder is. A read that fails is logged and reads as none. */
const remembered = async ({
  files,
  log,
  dataDir,
  instance,
}: ShellLookDeps): Promise<{ look: LookPick; fresh: boolean }> => {
  try {
    const kept = storedLook(await files.readText(lookFile(dataDir)));
    if (kept !== undefined) return { look: kept, fresh: false };
  } catch (error) {
    log.warn('look-read-failed', { reason: errorText(error) });
  }
  let usedBefore = false;
  try {
    usedBefore = await files.exists(join(dataDir, STUDIO_DATABASE));
  } catch (error) {
    log.warn('look-read-failed', { reason: errorText(error) });
  }
  return { look: firstLook({ instance, usedBefore }), fresh: true };
};

/**
 * Starts the window's look: reads (or decides and writes) it, sets the shell's language, and follows the system's theme. Call it
 * after the app is ready and before the first window, the tray or a page.
 */
export const startShellLook = async (deps: ShellLookDeps): Promise<ShellLook> => {
  const { files, log, theme, dataDir } = deps;
  const first = await remembered(deps);
  let look = first.look;
  let window: ShellWindow | undefined;
  /** Saves one after another, so two quick picks never write the same temp file at once. */
  let saving: Promise<void> = Promise.resolve();
  const dark = (): boolean => lookIsDark(look, theme.appsAreDark());
  const state = (): LookState => ({
    look,
    languages: theme.preferredLanguages(),
    dark: theme.appsAreDark(),
  });
  /** The shell's pages (start, notice, crash) draw in the look's theme and speak its language from the next page. */
  const speak = (): Promise<void> => {
    setShellDark(dark());
    return setShellLanguage(spokenLanguage(look, theme.preferredLanguages()));
  };
  /** Writes the look; false when it could not be kept. */
  const save = (): Promise<boolean> => {
    const text = JSON.stringify(look);
    const written = saving.then(async () => {
      await files.makeFolder(dirname(lookFile(dataDir)));
      await files.writeAtomic(lookFile(dataDir), `${text}\n`);
    });
    saving = written.catch(() => undefined);
    return written.then(
      () => true,
      (error: unknown) => {
        log.warn('look-save-failed', { reason: errorText(error) });
        return false;
      },
    );
  };
  /** Shows the look on the window: its ground and the push. */
  const show = (): void => {
    if (window === undefined || window.isDestroyed()) return;
    window.setBackgroundColor(lookBackground(dark()));
    window.send(LOOK_CHANNEL, state());
  };
  await speak();
  if (first.fresh) await save();
  // A change of the system's theme or languages shows at once on a look that follows it.
  theme.onChange(() => {
    void speak().then(show);
  });
  return {
    state,
    dark,
    set: async (next) => {
      const before = look;
      look = next;
      if (await save()) {
        await speak();
        show();
        log.info('look', { language: next.language, theme: next.theme });
        return state();
      }
      // Not kept: the shell goes on with the look it still has on disk, and the page puts its pick back.
      look = before;
      return undefined;
    },
    attach: (target) => {
      window = target;
    },
  };
};
