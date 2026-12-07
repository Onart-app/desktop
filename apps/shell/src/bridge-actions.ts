/**
 * What the bridge calls do in the main process, over ports.
 * The page names frames and a purpose; every file path comes from the studio API (`frames.get`
 * through `StudioApiPort.dragPath` and `framePath`), never from the page. The sender is checked before any of
 * these run (`ipc.ts`). Nothing here imports Electron.
 */
import {
  FrameIdSchema,
  MAX_FRAMES_PER_CALL,
  WindowsAbsolutePathSchema,
} from '@onart/contracts/light';

import { FILE_PURPOSES, FOLDER_PURPOSES } from './bridge.ts';
import { words } from './speech.ts';

import type { AutostartState, BridgeAnswer, FolderPurpose } from './bridge.ts';
import type { AppPort, DialogPort, IpcCaller, LoginItemPort, StudioApiPort } from './ports.ts';
import type { FrameId } from '@onart/contracts';

const OK: BridgeAnswer = { ok: true };
const INVALID: BridgeAnswer = { ok: false, reason: 'invalid' };
const NOT_FOUND: BridgeAnswer = { ok: false, reason: 'not-found' };
const FAILED: BridgeAnswer = { ok: false, reason: 'failed' };

/** The folder the dialog opens in, from what the page sent: a Windows absolute path, else undefined (it is only a hint, never acted on). */
const startOf = (raw: unknown): string | undefined => {
  const checked = WindowsAbsolutePathSchema.safeParse(raw);
  return checked.success ? checked.data : undefined;
};

/** One frame id from what the page sent; undefined when it is anything else (a path, a number, nothing). */
const idOf = (raw: unknown): FrameId | undefined => {
  const checked = FrameIdSchema.safeParse(raw);
  return checked.success ? checked.data : undefined;
};

/** Whether `raw` is a list of 1 to {@link MAX_FRAMES_PER_CALL} entries. */
const isDragList = (raw: unknown): raw is unknown[] =>
  Array.isArray(raw) && raw.length > 0 && raw.length <= MAX_FRAMES_PER_CALL;

/** The distinct frame ids of a drag, or undefined when the list is the wrong size or any entry is not an id. */
const idsOf = (raw: unknown): FrameId[] | undefined => {
  if (!isDragList(raw)) return undefined;
  const ids = raw.map(idOf);
  return ids.every((id) => id !== undefined) ? [...new Set(ids)] : undefined;
};

/** How many `frames.get` calls run at once while a drag collects its paths. */
const LOOKUPS_IN_FLIGHT = 8;

/**
 * The files an OS drag of `ids` hands out, in order (`StudioApiPort.dragPath`: a frame of the anonymous session comes as a plain
 * copy the studio wrote under its `drag` folder, never as its sealed container); a frame it does not know is left out. At most
 * {@link LOOKUPS_IN_FLIGHT} calls run at once, so a big selection does not flood the studio.
 */
const pathsOf = async (api: StudioApiPort, ids: readonly FrameId[]): Promise<string[]> => {
  const found: (string | undefined)[] = new Array<string | undefined>(ids.length).fill(undefined);
  const queue = ids.entries();
  const worker = async (): Promise<void> => {
    for (const [index, id] of queue) {
      found[index] = await api.dragPath(id);
    }
  };
  await Promise.all(Array.from({ length: Math.min(LOOKUPS_IN_FLIGHT, ids.length) }, worker));
  return found.filter((path) => path !== undefined);
};

/**
 * `startDrag(frameIds)`: starts an OS drag of the frames' pictures (a session frame's plain copy). `invalid` for anything that
 * is not a list of frame ids, `not-found` when the studio knows none of them, `failed` when the
 * API or the drag fails; the frames it does not know are left out of the drag.
 */
export const dragFrames = async (
  api: StudioApiPort,
  caller: IpcCaller,
  raw: unknown,
): Promise<BridgeAnswer> => {
  const ids = idsOf(raw);
  if (ids === undefined) return INVALID;
  try {
    const paths = await pathsOf(api, ids);
    if (paths.length === 0) return NOT_FOUND;
    caller.startDrag(paths);
    return OK;
  } catch {
    return FAILED;
  }
};

/** `reveal(frameId)`: Explorer opens with the frame's file selected. Answers like {@link dragFrames}. */
export const revealFrame = async (
  api: StudioApiPort,
  app: AppPort,
  raw: unknown,
): Promise<BridgeAnswer> => {
  const id = idOf(raw);
  if (id === undefined) return INVALID;
  try {
    const path = await api.framePath(id);
    if (path === undefined) return NOT_FOUND;
    app.showItemInFolder(path);
    return OK;
  } catch {
    return FAILED;
  }
};

/** Whether `raw` names a folder purpose the shell has a dialog for. */
const purposeOf = (raw: unknown): FolderPurpose | undefined =>
  FOLDER_PURPOSES.find((purpose) => purpose === raw);

/**
 * `pickFolder(purpose)`: the native folder dialog. The chosen folder, or null when the user
 * cancelled, the purpose is unknown or the dialog failed. `rawStart` is the folder the dialog opens in (a
 * project's current root's parent); anything but a Windows absolute path is dropped.
 */
export const pickFolder = async (
  dialogs: DialogPort,
  raw: unknown,
  rawStart?: unknown,
): Promise<string | null> => {
  const purpose = purposeOf(raw);
  if (purpose === undefined) return null;
  const start = startOf(rawStart);
  try {
    const [first] = await dialogs.pickFolder({
      title: words().dataFolderBox.folderTitles[purpose],
      ...(start === undefined ? {} : { defaultPath: start }),
    });
    return first ?? null;
  } catch {
    return null;
  }
};

/**
 * `pickFile(purpose)`: the native open-file dialog, limited to `.zip`. The chosen file, or null when the user cancelled, the purpose is
 * unknown or the dialog failed. `rawStart` is the folder the dialog opens in, a hint dropped unless it is a Windows absolute path.
 */
export const pickFile = async (
  dialogs: DialogPort,
  raw: unknown,
  rawStart?: unknown,
): Promise<string | null> => {
  const purpose = FILE_PURPOSES.find((one) => one === raw);
  if (purpose === undefined) return null;
  const start = startOf(rawStart);
  try {
    const [first] = await dialogs.pickFile({
      title: words().dataFolderBox.fileTitles[purpose],
      filter: { name: words().dataFolderBox.zipFiles, extensions: ['zip'] },
      ...(start === undefined ? {} : { defaultPath: start }),
    });
    return first ?? null;
  } catch {
    return null;
  }
};

/** What the page is told where there is no login item (a dev run), and to a caller that is refused. */
export const AUTOSTART_UNAVAILABLE: AutostartState = { available: false, enabled: false };

/**
 * `getAutostart()`: what Windows has now. The login item exists in a packaged build
 * only, so a dev run is `available: false` and the page hides the row. A read that throws reads as off.
 */
export const getAutostart = (item: LoginItemPort | undefined): AutostartState => {
  if (item === undefined) return AUTOSTART_UNAVAILABLE;
  try {
    return { available: true, enabled: item.isEnabled() };
  } catch {
    return { available: true, enabled: false };
  }
};

/**
 * `setAutostart(on)`: writes the value, reads it back and answers with what it read, so a write
 * that did not take (Windows refused, or the user switched the entry off in Startup apps) shows the
 * real state and the page rolls its switch back. Anything but a boolean writes nothing.
 */
export const setAutostart = (item: LoginItemPort | undefined, raw: unknown): AutostartState => {
  if (item !== undefined && typeof raw === 'boolean') {
    try {
      item.setEnabled(raw);
    } catch {
      // The read-back below tells the page what is true.
    }
  }
  return getAutostart(item);
};
