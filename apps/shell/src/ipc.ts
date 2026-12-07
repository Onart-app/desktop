/**
 * The main-process half of the bridge: the bridge channels
 * are registered here, and every call is checked for its sender first — a frame outside the studio's origin is
 * answered `forbidden` (`null` for the folder picker) before anything is parsed or done.
 */
import {
  AUTOSTART_UNAVAILABLE,
  dragFrames,
  getAutostart,
  pickFile,
  pickFolder,
  revealFrame,
  setAutostart,
} from './bridge-actions.ts';
import { LookSchema } from '@onart/contracts/light';

import { BRIDGE_CHANNELS, ZOOM_ACTIONS } from './bridge.ts';
import { NO_CAPTURE_GUARD } from './capture-guard.ts';
import { isTrustedSender } from './guards.ts';

import type { BridgeAnswer, DataFolderAnswer, DataFolderInfo } from './bridge.ts';
import type { CaptureGuard } from './capture-guard.ts';
import type { Origins } from './guards.ts';
import type { ShellLook } from './look.ts';
import type { IpcCaller, ShellPorts } from './ports.ts';
import type { WindowOwner } from './window-owner.ts';
import type { WindowZoom } from './zoom.ts';

/** The ports the bridge handlers use. */
export type BridgePorts = Pick<ShellPorts, 'ipc' | 'app' | 'dialogs' | 'api' | 'loginItem'>;

/** The data folder as the bridge offers it; `data-folder-switch.ts` builds it. */
export interface DataFolderBridge {
  /** The folder this run uses and whether it can be changed. */
  readonly info: DataFolderInfo;
  /** `setDataFolder(path)`: judges again, has the studio serve the folder in this window, then writes the pointer. */
  set(raw: unknown): Promise<DataFolderAnswer>;
}

/** A run with no pointer to change (a dev run, a test): the page sees a folder it cannot change. */
const UNAVAILABLE = (): Promise<DataFolderAnswer> =>
  Promise.resolve({ ok: false, reason: 'unavailable' });
const NO_DATA_FOLDER: DataFolderBridge = {
  info: { path: '', changeable: false, root: null },
  set: UNAVAILABLE,
};

/**
 * A run that reports its data folder but cannot change it (an app instance; it is pinned by `--data-dir`):
 * the page learns the folder in force, and the settings row stays hidden (`changeable: false`).
 */
export const pinnedDataFolder = (path: string): DataFolderBridge => ({
  info: { path, changeable: false, root: null },
  set: UNAVAILABLE,
});

const FORBIDDEN: BridgeAnswer = { ok: false, reason: 'forbidden' };
const INVALID: BridgeAnswer = { ok: false, reason: 'invalid' };
const OK: BridgeAnswer = { ok: true };
const DATA_FOLDER_FORBIDDEN: DataFolderAnswer = { ok: false, reason: 'forbidden' };

/** The questions the shell asks through the page (the owner of the window answers for them). */
export type QuestionBridge = Pick<WindowOwner, 'questionsReady' | 'answerQuestion'>;

/** A run that asks nothing through the page (an app instance never stops the studio, so it has no warning). */
const NO_QUESTIONS: QuestionBridge = {
  questionsReady: () => undefined,
  answerQuestion: () => undefined,
};

/** What the window offers the page besides the shell's own acts. */
export interface WindowBridges {
  readonly questions?: QuestionBridge;
  readonly zoom?: ZoomBridge;
  readonly look?: LookBridge;
  readonly capture?: CaptureGuard;
}

/** The window's look as the bridge reads and picks it. */
export type LookBridge = Pick<ShellLook, 'state' | 'set'>;

/**
 * The synchronous calls: the page waits for each of them (the look before its first paint, the capture guard before the session's
 * frames render), and Electron holds a synchronous call that has no listener for 30 seconds. They are registered before the first
 * window exists, so no page ever waits for a handler. A frame outside the studio is answered nothing (`null`; the capture guard:
 * `false`, nothing changed); a capture value that is not a boolean changes nothing and is answered as the guard stands.
 */
export const registerSyncHandlers = (
  ipc: BridgePorts['ipc'],
  origin: () => Origins,
  window: Pick<WindowBridges, 'look' | 'capture'>,
): void => {
  const { look, capture = NO_CAPTURE_GUARD } = window;
  const trusted = trustedBy(origin);
  ipc.handleSync(BRIDGE_CHANNELS.lookSync, (caller) =>
    look !== undefined && trusted(caller) ? look.state() : null,
  );
  ipc.handleSync(BRIDGE_CHANNELS.captureGuard, (caller, [on]) => {
    if (!trusted(caller)) return false;
    return typeof on === 'boolean' ? capture.set(on) : capture.state();
  });
};

/** A look pick from a frame outside the studio, or one that is not a look: nothing is answered and nothing changes. */
const registerLookHandlers = (
  ipc: BridgePorts['ipc'],
  trusted: (caller: IpcCaller) => boolean,
  look: LookBridge | undefined,
): void => {
  ipc.handle(BRIDGE_CHANNELS.setLook, async (caller, [raw]) => {
    const asked = LookSchema.safeParse(raw);
    if (look === undefined || !trusted(caller) || !asked.success) return null;
    return (await look.set(asked.data)) ?? null;
  });
};

/** The window's zoom as the bridge reads and steps it. */
export type ZoomBridge = Pick<WindowZoom, 'state' | 'apply'>;

/** A run with no zoom to keep (an app instance): the page sees none. */
const NO_ZOOM: ZoomBridge = {
  state: () => ({ available: false, factor: 1, steps: [] }),
  apply: () => ({ available: false, factor: 1, steps: [] }),
};

/** A zoom call: the zoom stands as it is for an action the bridge does not know, and for a caller outside the studio it is none. */
const registerZoomHandlers = (
  ipc: BridgePorts['ipc'],
  trusted: (caller: IpcCaller) => boolean,
  zoom: ZoomBridge,
): void => {
  ipc.handle(BRIDGE_CHANNELS.getZoom, (caller) =>
    trusted(caller) ? zoom.state() : NO_ZOOM.state(),
  );
  ipc.handle(BRIDGE_CHANNELS.zoomAction, (caller, [action]) => {
    if (!trusted(caller)) return NO_ZOOM.state();
    const known = ZOOM_ACTIONS.find((one) => one === action);
    return known === undefined ? zoom.state() : zoom.apply(known);
  });
};

/** The page says it can ask, or answers: a frame outside the studio is `forbidden`, odd arguments are `invalid`. */
const registerQuestionHandlers = (
  ipc: BridgePorts['ipc'],
  trusted: (caller: IpcCaller) => boolean,
  questions: QuestionBridge,
): void => {
  ipc.handle(BRIDGE_CHANNELS.questionsReady, (caller) => {
    if (!trusted(caller)) return FORBIDDEN;
    questions.questionsReady();
    return OK;
  });
  ipc.handle(BRIDGE_CHANNELS.answerQuestion, (caller, [id, yes]) => {
    if (!trusted(caller)) return FORBIDDEN;
    if (typeof id !== 'number' || typeof yes !== 'boolean') return INVALID;
    questions.answerQuestion(id, yes);
    return OK;
  });
};

/** Whether a caller is a frame of the studio, by the origins as they stand at each call. */
const trustedBy =
  (origin: () => Origins) =>
  (caller: IpcCaller): boolean =>
    isTrustedSender(caller.senderUrl, origin());

/**
 * Registers the bridge's asynchronous channels. A call from a frame outside `origin()` is answered `forbidden`
 * (`pickFolder`: null, autostart: unavailable, the data folder: not changeable) and does nothing; one from the studio
 * page runs its body in `bridge-actions.ts`. `dataFolder` is the shell's pointer switch (a run without one cannot change the folder);
 * `window` is what the window offers the page: `questions` hears the page saying it can ask and its answers, `zoom` is the
 * window's zoom (a run without one answers that none is kept), `look` the look the page picks. The synchronous channels are
 * {@link registerSyncHandlers}.
 */
export const registerChannelHandlers = (
  ports: BridgePorts,
  origin: () => Origins,
  dataFolder: DataFolderBridge = NO_DATA_FOLDER,
  window: Pick<WindowBridges, 'questions' | 'zoom' | 'look'> = {},
): void => {
  const { questions = NO_QUESTIONS, zoom = NO_ZOOM, look } = window;
  const { ipc, app, dialogs, api, loginItem } = ports;
  const trusted = trustedBy(origin);
  ipc.handle(BRIDGE_CHANNELS.startDrag, (caller, [ids]) =>
    trusted(caller) ? dragFrames(api, caller, ids) : FORBIDDEN,
  );
  ipc.handle(BRIDGE_CHANNELS.reveal, (caller, [id]) =>
    trusted(caller) ? revealFrame(api, app, id) : FORBIDDEN,
  );
  ipc.handle(BRIDGE_CHANNELS.pickFolder, (caller, [purpose, start]) =>
    trusted(caller) ? pickFolder(dialogs, purpose, start) : null,
  );
  ipc.handle(BRIDGE_CHANNELS.pickFile, (caller, [purpose, start]) =>
    trusted(caller) ? pickFile(dialogs, purpose, start) : null,
  );
  ipc.handle(BRIDGE_CHANNELS.getAutostart, (caller) =>
    trusted(caller) ? getAutostart(loginItem) : AUTOSTART_UNAVAILABLE,
  );
  ipc.handle(BRIDGE_CHANNELS.setAutostart, (caller, [on]) =>
    trusted(caller) ? setAutostart(loginItem, on) : AUTOSTART_UNAVAILABLE,
  );
  ipc.handle(BRIDGE_CHANNELS.getDataFolder, (caller) =>
    trusted(caller) ? dataFolder.info : NO_DATA_FOLDER.info,
  );
  ipc.handle(BRIDGE_CHANNELS.setDataFolder, (caller, [path]) =>
    trusted(caller) ? dataFolder.set(path) : DATA_FOLDER_FORBIDDEN,
  );
  registerQuestionHandlers(ipc, trusted, questions);
  registerZoomHandlers(ipc, trusted, zoom);
  registerLookHandlers(ipc, trusted, look);
};

/**
 * Registers every bridge channel at once, the synchronous ones and the asynchronous (a run that creates its window after this call,
 * as an app instance does); the user's shell registers the two halves apart, the synchronous before its first window.
 */
export const registerBridgeHandlers = (
  ports: BridgePorts,
  origin: () => Origins,
  dataFolder: DataFolderBridge = NO_DATA_FOLDER,
  window: WindowBridges = {},
): void => {
  registerSyncHandlers(ports.ipc, origin, window);
  registerChannelHandlers(ports, origin, dataFolder, window);
};
