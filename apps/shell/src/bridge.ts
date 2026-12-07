/**
 * The page-side bridge `window.onartShell`: the channel names the preload
 * and the main process share, the shape of the API and the pure function that builds it.
 * The page names frames and a folder purpose, never a path: the main process resolves files
 * through the studio API (`bridge-actions.ts`). Nothing here imports Electron, so the preload
 * (a sandboxed CJS bundle) stays small and a test can run it.
 */

import type { DataFolderRefusalReason } from '@onart/contracts';

import type { AgentActivity } from './ports.ts';

/** The name the page sees: `window.onartShell`. */
export const BRIDGE_KEY = 'onartShell';

/** The IPC channels of the bridge calls; the main process answers exactly these. */
export const BRIDGE_CHANNELS = {
  startDrag: 'onart-shell:start-drag',
  reveal: 'onart-shell:reveal',
  pickFolder: 'onart-shell:pick-folder',
  pickFile: 'onart-shell:pick-file',
  getAutostart: 'onart-shell:get-autostart',
  setAutostart: 'onart-shell:set-autostart',
  getDataFolder: 'onart-shell:get-data-folder',
  setDataFolder: 'onart-shell:set-data-folder',
  windowAction: 'onart-shell:window-action',
  getWindowState: 'onart-shell:get-window-state',
  questionsReady: 'onart-shell:questions-ready',
  answerQuestion: 'onart-shell:answer-question',
  getZoom: 'onart-shell:get-zoom',
  zoomAction: 'onart-shell:zoom-action',
  setLook: 'onart-shell:set-look',
  /** Answered synchronously (`sendSync`) from the shell's memory: the page's `<head>` script needs the look before its first paint. */
  lookSync: 'onart-shell:look-sync',
  /** Answered synchronously (`sendSync`): the page says whether the window must be hidden from screen capture, and learns whether it is, before its frames render. */
  captureGuard: 'onart-shell:capture-guard',
} as const;

/**
 * The channel the main process pushes the window's look on, whatever changed it (a pick, an agent's command, the system's theme):
 * `webContents.send(LOOK_CHANNEL, state)`, heard through {@link OnartShell.onLook}. A push, so it is not in {@link BRIDGE_CHANNELS}.
 */
export const LOOK_CHANNEL = 'onart-shell:look';

/** The languages a look picks from (the contracts' `LOOK_LANGUAGES`; the preload imports nothing, so a test compares the two). */
const LOOK_LANGUAGE_PICKS = ['system', 'uk', 'en'] as const;

/** The themes a look picks from (the contracts' `LOOK_THEMES`). */
const LOOK_THEME_PICKS = ['system', 'dark', 'light'] as const;

/** What the window's look is: a pick of each field (the contracts' `Look`). */
export interface LookPick {
  readonly language: (typeof LOOK_LANGUAGE_PICKS)[number];
  readonly theme: (typeof LOOK_THEME_PICKS)[number];
}

/**
 * The window's look as the page sees it: what is picked, and what the system gives for «Як у системі» (the shell's own list of languages
 * and its apps theme), so the window, the tray and the shell's pages agree.
 */
export interface LookState {
  readonly look: LookPick;
  /** The system's preferred languages, most wanted first. */
  readonly languages: readonly string[];
  /** True when the system's apps theme is dark. */
  readonly dark: boolean;
}

/**
 * The channel the main process pushes the window's zoom on, whatever changed it (a key or the settings row):
 * `webContents.send(ZOOM_CHANNEL, state)`, heard through {@link OnartShell.onZoom}. A push, so it is not in {@link BRIDGE_CHANNELS}.
 */
export const ZOOM_CHANNEL = 'onart-shell:zoom';

/** What the page may ask of the window's zoom (`zoomAction`); anything else is answered as the zoom stands. */
export const ZOOM_ACTIONS = ['in', 'out', 'reset'] as const;

/** What the page may ask of the window's zoom: one step more, one step less, or 100 %. */
export type ZoomAction = (typeof ZOOM_ACTIONS)[number];

/** The window's zoom as the page sees it. `available` is false where the shell keeps no zoom (an app instance, a refused caller). */
export interface ZoomState {
  readonly available: boolean;
  /** 1 is 100 %. */
  readonly factor: number;
  /** The factors a step moves through, smallest first: the shell owns the list, the page draws its row from it. Empty where there is no zoom. */
  readonly steps: readonly number[];
}

/**
 * The channel the main process pushes a question on (`webContents.send(QUESTION_CHANNEL, question)`): the shell is about to stop
 * the backend while work would be lost, and the page asks with its own confirm. Heard through {@link OnartShell.onQuestion}.
 */
export const QUESTION_CHANNEL = 'onart-shell:question';

/** A question the shell asks through the page: the words are the shell's, the confirm is the page's. */
export interface ShellQuestion {
  /** Names the question; the answer carries it back. */
  readonly id: number;
  /** The question, said whole. */
  readonly message: string;
  /** The button that goes ahead. */
  readonly confirmLabel: string;
  /** The button that backs out. */
  readonly cancelLabel: string;
}

/**
 * The channel the main process pushes the window's maximize state on: `webContents.send(
 * WINDOW_STATE_CHANNEL, { maximized })`, heard by the top bar's window buttons. A push, not an invoke,
 * so it is not in {@link BRIDGE_CHANNELS}.
 */
export const WINDOW_STATE_CHANNEL = 'onart-shell:window-state';

/**
 * The channel the main process pushes a broken save on: `webContents.send(SAVE_FAILED_CHANNEL)` when a download of
 * the window ended interrupted, heard by the toast «Не вдалося зберегти файл». A push with no payload, so it is not in
 * {@link BRIDGE_CHANNELS} (the page can call nothing over it).
 */
export const SAVE_FAILED_CHANNEL = 'onart-shell:save-failed';

/** What the page may ask of its window (`windowAction`); anything else is answered `invalid`. */
export const WINDOW_ACTIONS = ['minimize', 'toggle-maximize', 'close', 'raise'] as const;

/** What the page may ask of its window. */
export type WindowAction = (typeof WINDOW_ACTIONS)[number];

/** The window's state as the page sees it. */
export interface WindowState {
  /** True while the window is maximized. */
  readonly maximized: boolean;
}

/**
 * The channel the main process pushes an agent request on: `webContents.send(
 * AGENT_ACTIVITY_CHANNEL, activity)`, heard by the page's strip «агент працює». A push, not an
 * invoke, so it is not in {@link BRIDGE_CHANNELS} (the page can call nothing over it).
 */
export const AGENT_ACTIVITY_CHANNEL = 'onart-shell:agent-activity';

/**
 * The `additionalArguments` switch the main process gives the window when the agent API runs in it;
 * the preload reads it from `process.argv` into {@link OnartShell.agent}. The shell passes it as an
 * `additionalArguments` entry (`agentArguments` in `agent-start.ts`).
 * Checked live: the sandboxed preload sees it, and the strip lights.
 */
export const AGENT_ARGUMENT = '--onart-agent';

/** Longest caller name or route the page gets; a longer one is cut (the strip paints, never reads it). */
const ACTIVITY_TEXT_MAX = 80;
/** The strip's lit time stays inside these seconds, whatever the main process sends. */
const ACTIVITY_TTL_MIN_SEC = 1;
const ACTIVITY_TTL_MAX_SEC = 120;

/**
 * What a folder is picked for. The page names the purpose and the main process words the dialog:
 * the settings' `paths.gallery`, `paths.models` and `paths.engine` and the app's data
 * folder (`data`), the app's root (`root`), a project's folder (`project`: «Змінити теку…») and a workspace's storage
 * place (`place`, 6.13c).
 */
export const FOLDER_PURPOSES = [
  'gallery',
  'models',
  'engine',
  'data',
  'root',
  'project',
  'place',
  'transfer',
] as const;

/** What a folder is picked for. */
export type FolderPurpose = (typeof FOLDER_PURPOSES)[number];

/** What a file is picked for: the settings or gallery file an import reads (`transfer`, a `.zip`). */
export const FILE_PURPOSES = ['transfer'] as const;

/** What a file is picked for. */
export type FilePurpose = (typeof FILE_PURPOSES)[number];

/** Why a call did nothing. `forbidden`: the sender is not the studio page. `invalid`: the arguments are not frame ids. `not-found`: the studio knows no such frame. `failed`: the OS or the studio API failed. */
export type BridgeFailure = 'forbidden' | 'invalid' | 'not-found' | 'failed';

/** What `startDrag` and `reveal` answer. */
export type BridgeAnswer =
  { readonly ok: true } | { readonly ok: false; readonly reason: BridgeFailure };

/**
 * The autostart setting as Windows has it. `available` is false when the shell has no
 * login item (a dev run) or the call was refused: the page then hides the row.
 */
export interface AutostartState {
  readonly available: boolean;
  /** Whether Windows starts Onart at login right now (read back, never assumed). */
  readonly enabled: boolean;
}

/**
 * The app's data folder as the shell runs with it. `changeable` is false in a dev run
 * and in a run given `--data-dir` (no pointer decides there), and for a refused caller (`path` is then empty).
 */
export interface DataFolderInfo {
  readonly path: string;
  readonly changeable: boolean;
  /** The root whose `data` folder this is (`<root>data`), the one «Змінити» of the first run moves; null when there is none to change (no pointer, or a data folder named otherwise). */
  readonly root: string | null;
}

/**
 * Why `setDataFolder` did nothing. `forbidden`: the sender is not the studio page. `invalid`: not a path.
 * `unavailable`: this run has no pointer to change. `refused`: the server's judge said no (`why`).
 * `busy`: a job runs or waits. `failed`: the judge could not be reached, the folder did not open (the old one
 * is back in force) or the pointer could not be written.
 */
export type DataFolderFailure =
  'forbidden' | 'invalid' | 'unavailable' | 'refused' | 'busy' | 'failed';

/** What `setDataFolder` answers: on success the studio of the new folder is already serving this window. */
export type DataFolderAnswer =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: DataFolderFailure;
      /** The typed reason of the server's refusal, with `reason: 'refused'`. */
      readonly why?: DataFolderRefusalReason;
    };

/** Stops a subscription made with {@link OnartShell.onAgentActivity}. */
export type Unsubscribe = () => void;

/** The API the page gets. Frame ids, a purpose, a switch and a folder path to judge; never a file path to act on. */
export interface OnartShell {
  /**
   * Whether the agent API runs in this shell (the main process passed {@link AGENT_ARGUMENT}). Only
   * a flag: the page never learns the API's port or token.
   */
  readonly agent: boolean;
  /**
   * Hears each request an agent makes of this window: the strip «агент працює» paints
   * from it and nothing else. The listener gets a copy (name, time, lit seconds, route), never
   * the IPC event. Returns the function that stops listening.
   */
  onAgentActivity(listener: (activity: AgentActivity) => void): Unsubscribe;
  /**
   * Starts an OS drag of the frames' files; the drop target (Photoshop, Figma, Explorer) gets the files. The page calls
   * it while the mouse button is still held, when a pointer carry leaves the window (the page releases its
   * pointer capture first, then calls this), not from a `dragstart`.
   */
  startDrag(frameIds: readonly string[]): Promise<BridgeAnswer>;
  /** Shows a frame's file in Explorer. */
  reveal(frameId: string): Promise<BridgeAnswer>;
  /**
   * Opens the native folder dialog; the chosen folder, or null when the user cancelled (or the call was refused).
   * `start` is the folder the dialog opens in (a hint only: the main process ignores one that is not a Windows path).
   */
  pickFolder(purpose: FolderPurpose, start?: string): Promise<string | null>;
  /** Opens the native open-file dialog for a purpose; the chosen file, or null when the user cancelled (or the call was refused). */
  pickFile(purpose: FilePurpose, start?: string): Promise<string | null>;
  /** Whether Windows starts the app at login; `available: false` where there is no login item. */
  getAutostart(): Promise<AutostartState>;
  /** Turns autostart on or off, reads it back from Windows and answers what it read; the page rolls its switch back to it. */
  setAutostart(on: boolean): Promise<AutostartState>;
  /** The data folder this run uses and whether it can be changed. */
  getDataFolder(): Promise<DataFolderInfo>;
  /**
   * Moves the app to another data folder. The path is only a pointer: the main process
   * has the server judge it again, refuses while a job runs or waits, has the studio serve the folder
   * in this same window and process, then writes the pointer. Nothing is moved; the old folder stays as it is.
   */
  setDataFolder(path: string): Promise<DataFolderAnswer>;
  /**
   * Asks the frameless window to minimize, toggle maximize or close. `close` is the
   * window's normal close: the user's window hides to the tray, an app instance quits.
   */
  windowAction(action: WindowAction): Promise<BridgeAnswer>;
  /** Whether the window is maximized right now (read once at mount; {@link OnartShell.onWindowState} keeps it after). */
  getWindowState(): Promise<WindowState>;
  /**
   * Hears the window being maximized or restored. The listener gets a validated copy,
   * never the IPC event; a push whose `maximized` is not a boolean is ignored. Returns the function that stops listening.
   */
  onWindowState(listener: (state: WindowState) => void): Unsubscribe;
  /**
   * Hears a download of this window end broken: a frame's «Зберегти як…» that was interrupted, for the toast. A save the
   * lead cancelled himself is not heard. The listener gets no payload. Returns the function that stops listening.
   */
  onSaveFailed(listener: () => void): Unsubscribe;
  /**
   * Hears the questions the shell asks through the page (the busy warning before a stop or a quit). Listening tells the shell the
   * page can ask, so the page calls it once at mount (a reloaded page calls it again, and a question still open is sent again).
   * The listener gets a validated copy. Returns the function that stops listening.
   */
  onQuestion(listener: (question: ShellQuestion) => void): Unsubscribe;
  /** Answers question `id`: true goes ahead, false backs out. */
  answerQuestion(id: number, yes: boolean): Promise<BridgeAnswer>;
  /** The window's zoom now. */
  getZoom(): Promise<ZoomState>;
  /** Steps the window's zoom (what Ctrl+=, Ctrl+− and Ctrl+0 do) and answers how it stands after. */
  zoomAction(action: ZoomAction): Promise<ZoomState>;
  /** Hears the window's zoom change, by a key or by `zoomAction`. The listener gets a validated copy. Returns the function that stops listening. */
  onZoom(listener: (state: ZoomState) => void): Unsubscribe;
  /**
   * The window's look as the shell held it when this page loaded (a synchronous read from the shell's memory, so the `<head>` script
   * paints the right theme at once); undefined where the shell keeps none (a refused caller, an older shell).
   */
  readonly look: LookState | undefined;
  /** Picks the window's look; the shell keeps it, applies it to its tray and pages, and answers the look in force (undefined when refused or not kept). */
  setLook(look: LookPick): Promise<LookState | undefined>;
  /** Hears the window's look change, by whatever means. The listener gets a validated copy. Returns the function that stops listening. */
  onLook(listener: (state: LookState) => void): Unsubscribe;
  /**
   * Says whether the window must be hidden from screen capture (the page shows the anonymous session's workspace). Synchronous: the shell
   * has set it when this returns, which is before the page renders the session's frames. Answers whether the window is protected now;
   * `false` after asking for `true` is a refusal (a caller outside the studio, a window that is gone, a shell that keeps no guard).
   */
  setCaptureGuard(on: boolean): boolean;
}

/** The slice of `ipcRenderer` the bridge needs; `on` and `removeListener` are only for the agent strip's push. */
export interface BridgeInvoker {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on?(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
  removeListener?(channel: string, listener: (event: unknown, ...args: unknown[]) => void): unknown;
  /** `ipcRenderer.sendSync`: only the look (read once, at load) and the capture guard (said at mount and at every change) go this way. */
  sendSync?(channel: string, ...args: unknown[]): unknown;
}

/** What the preload knows about this window besides the IPC: set from its `process.argv`. */
export interface BridgeOptions {
  /** True when the main process passed {@link AGENT_ARGUMENT}. */
  readonly agent?: boolean;
  /**
   * False when the page is not a web page (the shell's own `data:` pages, which the window shows before the studio): it makes no
   * synchronous call into the shell, so a page that is not the studio's never holds the main process or waits on it. Absent: true.
   */
  readonly web?: boolean;
}

/** The slice of `contextBridge` the bridge needs. */
export interface BridgeWorld {
  exposeInMainWorld(key: string, api: OnartShell): void;
}

const FAILURES: readonly BridgeFailure[] = ['forbidden', 'invalid', 'not-found', 'failed'];
const DATA_FOLDER_FAILURES: readonly DataFolderFailure[] = [
  'forbidden',
  'invalid',
  'unavailable',
  'refused',
  'busy',
  'failed',
];

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === 'object' && raw !== null;

/** The `reason` of a refused answer; a reason the main process never sends reads `failed`. */
const reasonOf = (raw: unknown): BridgeFailure => {
  const reason = isRecord(raw) ? raw.reason : undefined;
  return FAILURES.find((known) => known === reason) ?? 'failed';
};

/** Reads what the main process answered into a {@link BridgeAnswer}. */
const answerOf = (raw: unknown): BridgeAnswer =>
  isRecord(raw) && raw.ok === true ? { ok: true } : { ok: false, reason: reasonOf(raw) };

/** Reads what the main process answered into an {@link AutostartState}; anything odd reads as unavailable. */
const autostartOf = (raw: unknown): AutostartState =>
  isRecord(raw) && raw.available === true
    ? { available: true, enabled: raw.enabled === true }
    : { available: false, enabled: false };

/** Reads what the main process answered into a {@link DataFolderInfo}; anything odd reads as not changeable. */
const dataFolderInfoOf = (raw: unknown): DataFolderInfo =>
  isRecord(raw) && typeof raw.path === 'string'
    ? {
        path: raw.path,
        changeable: raw.changeable === true,
        root: typeof raw.root === 'string' ? raw.root : null,
      }
    : { path: '', changeable: false, root: null };

/** The `reason` of a refused `setDataFolder`; a reason the main process never sends reads `failed`. */
const dataFolderReasonOf = (raw: Record<string, unknown>): DataFolderFailure =>
  DATA_FOLDER_FAILURES.find((known) => known === raw.reason) ?? 'failed';

/** The server's typed refusal the main process passes on in `why`, when there is one. */
const whyOf = (raw: Record<string, unknown>): { why: DataFolderRefusalReason } | undefined =>
  typeof raw.why === 'string' ? { why: raw.why as DataFolderRefusalReason } : undefined;

/** Reads what the main process answered into a {@link DataFolderAnswer}. */
const dataFolderAnswerOf = (raw: unknown): DataFolderAnswer => {
  const answer = isRecord(raw) ? raw : {};
  if (answer.ok === true) return { ok: true };
  return { ok: false, reason: dataFolderReasonOf(answer), ...whyOf(answer) };
};

/** Reads what the main process answered into a {@link WindowState}; anything odd reads as not maximized. */
const windowStateOf = (raw: unknown): WindowState => ({
  maximized: isRecord(raw) && raw.maximized === true,
});

/** The zoom the page may be shown; anything odd reads as no zoom at all. */
const ZOOM_OFF: ZoomState = { available: false, factor: 1, steps: [] };

/** The most steps the page takes in a zoom list. */
const ZOOM_STEPS_MAX = 32;

const isFactor = (raw: unknown): raw is number =>
  typeof raw === 'number' && Number.isFinite(raw) && raw > 0;

/** Reads what the main process answered or pushed into a {@link ZoomState}. */
const zoomOf = (raw: unknown): ZoomState => {
  if (!isRecord(raw) || raw.available !== true) return ZOOM_OFF;
  const { factor, steps } = raw;
  return isFactor(factor) &&
    Array.isArray(steps) &&
    steps.length > 0 &&
    steps.length <= ZOOM_STEPS_MAX &&
    steps.every(isFactor)
    ? { available: true, factor, steps: [...steps] }
    : ZOOM_OFF;
};

/** The most system languages the page takes. */
const LOOK_LANGUAGES_MAX = 16;

/** Reads what the main process answered or pushed into a {@link LookState}; anything odd is `undefined`. */
const lookStateOf = (raw: unknown): LookState | undefined => {
  if (!isRecord(raw) || !isRecord(raw.look) || !Array.isArray(raw.languages)) return undefined;
  const { language, theme } = raw.look;
  const picked = LOOK_LANGUAGE_PICKS.find((one) => one === language);
  const dressed = LOOK_THEME_PICKS.find((one) => one === theme);
  if (picked === undefined || dressed === undefined || typeof raw.dark !== 'boolean') {
    return undefined;
  }
  return {
    look: { language: picked, theme: dressed },
    languages: raw.languages
      .filter((tag): tag is string => typeof tag === 'string')
      .slice(0, LOOK_LANGUAGES_MAX),
    dark: raw.dark,
  };
};

/** The look the shell holds, read once at load; a preload with no synchronous call or a refused read gives none. */
const syncLookOf = (invoker: BridgeInvoker, web: boolean): LookState | undefined => {
  if (!web) return undefined;
  try {
    return lookStateOf(invoker.sendSync?.(BRIDGE_CHANNELS.lookSync));
  } catch {
    // A shell that does not answer leaves the page to its own storage and the system's theme.
    return undefined;
  }
};

/** A pushed text, cut to the length the page gets; anything else is `undefined`. */
const textOf = (raw: unknown): string | undefined =>
  typeof raw === 'string' ? raw.slice(0, ACTIVITY_TEXT_MAX) : undefined;

/** A pushed number that is finite; anything else is `undefined`. */
const numberOf = (raw: unknown): number | undefined =>
  typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;

/** The fields of an activity as read; `undefined` marks one the main process did not send right. */
interface ActivityParts {
  readonly name: string | undefined;
  readonly call: string | undefined;
  readonly at: number | undefined;
  readonly ttlSec: number | undefined;
}

const isWhole = (parts: ActivityParts): parts is AgentActivity =>
  Object.values(parts).every((part) => part !== undefined);

/** Reads a pushed payload into an {@link AgentActivity}; anything odd is `undefined` and the strip stays as it was. */
const activityOf = (raw: unknown): AgentActivity | undefined => {
  const source = isRecord(raw) ? raw : {};
  const parts: ActivityParts = {
    name: textOf(source.name),
    call: textOf(source.call),
    at: numberOf(source.at),
    ttlSec: numberOf(source.ttlSec),
  };
  return isWhole(parts)
    ? {
        ...parts,
        ttlSec: Math.min(ACTIVITY_TTL_MAX_SEC, Math.max(ACTIVITY_TTL_MIN_SEC, parts.ttlSec)),
      }
    : undefined;
};

/** Hears the push on `channel` over `invoker`; a window with no listening IPC hears nothing. Returns the function that stops. */
const hearPush = (
  invoker: BridgeInvoker,
  channel: string,
  heard: (event: unknown, raw: unknown) => void,
): Unsubscribe => {
  invoker.on?.(channel, heard);
  return () => {
    invoker.removeListener?.(channel, heard);
  };
};

/** Listens to the activity push over `invoker`; anything odd in a push is ignored. */
const listenActivity = (
  invoker: BridgeInvoker,
  listener: (activity: AgentActivity) => void,
): Unsubscribe =>
  hearPush(invoker, AGENT_ACTIVITY_CHANNEL, (_event, raw) => {
    const activity = activityOf(raw);
    if (activity !== undefined) listener(activity);
  });

/** Listens to the window-state push over `invoker`; a push whose `maximized` is not a boolean is ignored. */
const listenWindowState = (
  invoker: BridgeInvoker,
  listener: (state: WindowState) => void,
): Unsubscribe =>
  hearPush(invoker, WINDOW_STATE_CHANNEL, (_event, raw) => {
    if (isRecord(raw) && typeof raw.maximized === 'boolean') listener({ maximized: raw.maximized });
  });

/** Reads a pushed payload into a {@link ShellQuestion}; anything odd is `undefined`. */
const questionOf = (raw: unknown): ShellQuestion | undefined => {
  const source = isRecord(raw) ? raw : {};
  const { id, message, confirmLabel, cancelLabel } = source;
  return typeof id === 'number' &&
    typeof message === 'string' &&
    typeof confirmLabel === 'string' &&
    typeof cancelLabel === 'string'
    ? { id, message, confirmLabel, cancelLabel }
    : undefined;
};

/** Listens to the question push over `invoker`, then tells the shell the page can ask. */
const listenQuestion = (
  invoker: BridgeInvoker,
  listener: (question: ShellQuestion) => void,
): Unsubscribe => {
  const stop = hearPush(invoker, QUESTION_CHANNEL, (_event, raw) => {
    const question = questionOf(raw);
    if (question !== undefined) listener(question);
  });
  // A refused announcement loses nothing: the shell then asks on its own page.
  void invoker.invoke(BRIDGE_CHANNELS.questionsReady).catch(() => undefined);
  return stop;
};

/** The calls over `invoker`: nothing else is ever reachable from the page. */
export const buildBridge = (invoker: BridgeInvoker, options: BridgeOptions = {}): OnartShell => ({
  agent: options.agent === true,
  onAgentActivity: (listener) => listenActivity(invoker, listener),
  startDrag: async (frameIds) =>
    answerOf(await invoker.invoke(BRIDGE_CHANNELS.startDrag, frameIds)),
  reveal: async (frameId) => answerOf(await invoker.invoke(BRIDGE_CHANNELS.reveal, frameId)),
  pickFolder: async (purpose, start) => {
    const raw = await (start === undefined
      ? invoker.invoke(BRIDGE_CHANNELS.pickFolder, purpose)
      : invoker.invoke(BRIDGE_CHANNELS.pickFolder, purpose, start));
    return typeof raw === 'string' ? raw : null;
  },
  pickFile: async (purpose, start) => {
    const raw = await (start === undefined
      ? invoker.invoke(BRIDGE_CHANNELS.pickFile, purpose)
      : invoker.invoke(BRIDGE_CHANNELS.pickFile, purpose, start));
    return typeof raw === 'string' ? raw : null;
  },
  getAutostart: async () => autostartOf(await invoker.invoke(BRIDGE_CHANNELS.getAutostart)),
  setAutostart: async (on) => autostartOf(await invoker.invoke(BRIDGE_CHANNELS.setAutostart, on)),
  getDataFolder: async () => dataFolderInfoOf(await invoker.invoke(BRIDGE_CHANNELS.getDataFolder)),
  setDataFolder: async (path) =>
    dataFolderAnswerOf(await invoker.invoke(BRIDGE_CHANNELS.setDataFolder, path)),
  windowAction: async (action) =>
    answerOf(await invoker.invoke(BRIDGE_CHANNELS.windowAction, action)),
  getWindowState: async () => windowStateOf(await invoker.invoke(BRIDGE_CHANNELS.getWindowState)),
  onWindowState: (listener) => listenWindowState(invoker, listener),
  onSaveFailed: (listener) =>
    hearPush(invoker, SAVE_FAILED_CHANNEL, () => {
      listener();
    }),
  onQuestion: (listener) => listenQuestion(invoker, listener),
  answerQuestion: async (id, yes) =>
    answerOf(await invoker.invoke(BRIDGE_CHANNELS.answerQuestion, id, yes)),
  getZoom: async () => zoomOf(await invoker.invoke(BRIDGE_CHANNELS.getZoom)),
  zoomAction: async (action) => zoomOf(await invoker.invoke(BRIDGE_CHANNELS.zoomAction, action)),
  onZoom: (listener) =>
    hearPush(invoker, ZOOM_CHANNEL, (_event, raw) => {
      listener(zoomOf(raw));
    }),
  setCaptureGuard: (on) => {
    if (options.web === false) return false;
    try {
      return invoker.sendSync?.(BRIDGE_CHANNELS.captureGuard, on) === true;
    } catch {
      // A shell that does not answer has not protected the window: the page is told so.
      return false;
    }
  },
  look: syncLookOf(invoker, options.web !== false),
  setLook: async (look) => lookStateOf(await invoker.invoke(BRIDGE_CHANNELS.setLook, look)),
  onLook: (listener) =>
    hearPush(invoker, LOOK_CHANNEL, (_event, raw) => {
      const state = lookStateOf(raw);
      if (state !== undefined) listener(state);
    }),
});

/** Exposes the bridge as `window.onartShell`, and nothing besides it. */
export const exposeBridge = (
  world: BridgeWorld,
  invoker: BridgeInvoker,
  options: BridgeOptions = {},
): void => {
  world.exposeInMainWorld(BRIDGE_KEY, buildBridge(invoker, options));
};
