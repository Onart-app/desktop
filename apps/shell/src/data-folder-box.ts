/**
 * The page for a data folder that cannot be used: the pointer names a folder that is not there, or the file cannot
 * be read. The shell never starts an empty studio then, which would look like lost projects. It is a page in a window of the
 * shell's own (`early-window.ts`) with «Спробувати знову» (an unplugged drive may be back), «Типова тека» (writes the pointer `{ root }` to
 * the Onart folder's own root and starts there; `<home>\Onart` only for an older layout) and «Вийти»; closing the window is leaving.

 * A window needs a ready app and a ready app writes its profile, so Electron's folders are first pointed at the boot folder
 * under the installed `resources` (an uninstall removes it with them); the studio never runs in this process: every way out is
 * a fresh process through `relaunch` or `exit`.
 */
import { PRODUCT_NAME } from '@onart/contracts/light';

import { layoutRoot, pointerFile, pointerText, rootDataDir } from './data-folder.ts';
import { chooseOn, openEarlyWindow } from './early-window.ts';
import { applyShellPaths, shellPaths } from './paths.ts';
import { buttons, escapeHtml, shellPage } from './shell-page.ts';
import { words } from './speech.ts';

import type { DataFolderProblem } from './data-folder.ts';
import type { AppPort, DataFolderFilesPort, ShellPage, WindowFactory } from './ports.ts';

/** The ports the page uses. */
export interface BoxPorts {
  readonly app: AppPort;
  readonly windows: WindowFactory;
  readonly files: DataFolderFilesPort;
}

/** Where the page and the page alone keeps Electron's profile. */
export interface BoxPlace {
  /** The install folder: holds the pointer; its layout says the default root. */
  readonly install: string;
  /** The user's home folder: the default root of an older layout is `<home>\Onart`. */
  readonly home: string;
  /** Electron's folders for this short-lived process: `<resources>\boot`. */
  readonly bootDir: string;
}

/** The page for `problem`, offering the root `fallback` as the default folder (Ukrainian: the user reads it). */
export const problemBoxPage = (problem: DataFolderProblem, fallback: string): ShellPage => {
  const text = words().dataFolderBox;
  const what =
    problem.kind === 'missing'
      ? {
          heading: text.missingHeading,
          paragraphs: [text.missing(escapeHtml(problem.folder)), text.missingAdvice],
        }
      : { heading: text.unusableHeading, paragraphs: [escapeHtml(problem.message)] };
  return shellPage({
    heading: what.heading,
    paragraphs: [
      ...what.paragraphs,
      text.defaultFolderNote(buttons().defaultFolder.label, PRODUCT_NAME, escapeHtml(fallback)),
    ],
    buttons: [buttons().retry, buttons().defaultFolder, buttons().quit],
  });
};

/** Starts a fresh process and ends this one. */
const again = (app: AppPort): void => {
  app.relaunch();
  app.exit(0);
};

/** Writes the pointer to the layout's default root; the reason when it cannot be written. */
const useDefault = async (
  files: DataFolderFilesPort,
  place: BoxPlace,
): Promise<string | undefined> => {
  try {
    const fallback = rootDataDir(layoutRoot(place.install, place.home));
    await files.makeFolder(fallback);
    await files.writeAtomic(pointerFile(place.install), pointerText(fallback));
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

/**
 * Shows the page and does what the user picks, then leaves this process. Closing the window is «Вийти».
 * A pointer that cannot be written ends in the same page with the reason.
 */
export const handleDataFolderProblem = async (
  ports: BoxPorts,
  place: BoxPlace,
  problem: DataFolderProblem,
): Promise<void> => {
  const { app, windows, files } = ports;
  applyShellPaths(app, shellPaths(place.bootDir));
  await app.whenReady();
  const early = openEarlyWindow(windows);
  let current = problem;
  for (;;) {
    const choice = await chooseOn(
      early,
      problemBoxPage(current, layoutRoot(place.install, place.home)),
      ['retry', 'default-folder', 'quit'],
    );
    if (choice === 'quit') {
      app.exit(0);
      return;
    }
    if (choice === 'retry') {
      again(app);
      return;
    }
    const failure = await useDefault(files, place);
    if (failure === undefined) {
      again(app);
      return;
    }
    current = { kind: 'broken', message: words().dataFolderBox.pointerFailed(failure) };
  }
};
