/**
 * Where the shell finds the app's data folder: the order is the one the CLI reads too (`@onart/contracts/light`
 * `resolveDataFolder`: `--data-dir`, the install's pointer, an earlier build's folder, the layout's default); this file adds what
 * only the shell does, making the layout's default folder when it is missing. A pointer whose folder is missing, or that is
 * broken, never starts an empty studio: the caller shows a box (`data-folder-box.ts`). Synchronous: `main.ts` runs it in the
 * main script's first tick, so Electron's folders are set before Chromium fixes them. Nothing here imports Electron.
 */
import { resolveDataFolder as findDataFolder } from '@onart/contracts/light';

import type { DataFolderLookPort } from './ports.ts';
import type { DataFolderResolution, DataFolderSource } from '@onart/contracts/light';

/** What {@link resolveDataFolder} is given: as the shared order, with the look that can also make a folder. */
export interface ResolveInput {
  /** The checked `--data-dir`, or undefined when the flag is absent. */
  readonly explicit: string | undefined;
  /** The install folder of a packaged build; undefined in a dev run or a test (no pointer, no default). */
  readonly install: string | undefined;
  readonly look: DataFolderLookPort;
}

/** The shell's answer: the shared one, a ready folder being already made. */
export type ShellDataFolder =
  | Exclude<DataFolderResolution, { readonly kind: 'ready' }>
  | { readonly kind: 'ready'; readonly dataDir: string; readonly source: DataFolderSource };

/**
 * The data folder the shared order finds, with the layout's default made when it is missing. Throws when that folder cannot be
 * made.
 */
export const resolveDataFolder = (input: ResolveInput): ShellDataFolder => {
  const found = findDataFolder(input);
  if (found.kind !== 'ready') return found;
  if (found.create) input.look.makeFolder(found.dataDir);
  return { kind: 'ready', dataDir: found.dataDir, source: found.source };
};
