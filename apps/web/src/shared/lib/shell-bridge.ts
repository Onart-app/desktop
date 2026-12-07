import type { DataFolderRefusalReason, Look } from '@onart/contracts';

/** What a folder is picked for through the bridge: the settings' `paths.gallery`, `paths.models` and `paths.engine`, the app's `data` folder, its `root`, a `project`'s folder and a workspace's storage `place`. */
export type ShellFolderPurpose =
  'gallery' | 'models' | 'engine' | 'data' | 'root' | 'project' | 'place' | 'transfer';

/** What a file is picked for through the bridge: the `.zip` of a settings or gallery import. */
export type ShellFilePurpose = 'transfer';

/** What `startDrag` and `reveal` answer: done, or why not (`forbidden`, `invalid`, `not-found`, `failed`). */
export type ShellAnswer = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * `window.onartShell`, the bridge the Electron shell's preload exposes. The page
 * names frames and a purpose, never a path: the shell resolves files through the studio API.
 */
export interface ShellBridge {
  /** Starts an OS drag of the frames' files; `startCarry` calls it while the button is held, when a carry leaves the window. */
  startDrag(frameIds: readonly string[]): Promise<ShellAnswer>;
  /** Shows a frame's file in Explorer. */
  reveal(frameId: string): Promise<ShellAnswer>;
  /** The native folder dialog (opening in `start` when given): the chosen folder, or `null` when the user cancelled. */
  pickFolder(purpose: ShellFolderPurpose, start?: string): Promise<string | null>;
}

/** Windows' autostart setting as the shell read it back; `available` is false where the shell has no login item (a dev run). */
export interface ShellAutostart {
  readonly available: boolean;
  readonly enabled: boolean;
}

/** The app's data folder as the shell runs with it; `changeable` is false in a dev run and with `--data-dir`. */
export interface ShellDataFolder {
  readonly path: string;
  readonly changeable: boolean;
  /** The root whose `data` folder this is, which the first run's «Тека Onart» row names and changes; null where the shell has none to change. */
  readonly root: string | null;
}

/** Why `setDataFolder` did nothing; `why` carries the server's typed refusal with `reason: 'refused'`. */
export type ShellDataFolderFailure =
  'forbidden' | 'invalid' | 'unavailable' | 'refused' | 'busy' | 'failed';

/** What `setDataFolder` answers; on success the studio of the new folder already serves this window. */
export type ShellDataFolderAnswer =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: ShellDataFolderFailure;
      readonly why?: DataFolderRefusalReason;
    };

/** The bridge of a shell that also owns the program's own settings: autostart and the data folder. */
export interface AppShellBridge extends ShellBridge {
  /** Whether Windows starts the app at login. */
  getAutostart(): Promise<ShellAutostart>;
  /** Writes autostart, reads it back and answers what Windows has. */
  setAutostart(on: boolean): Promise<ShellAutostart>;
  /** The data folder in use and whether it can be changed. */
  getDataFolder(): Promise<ShellDataFolder>;
  /** Judges the folder again and has the studio serve it in the same window and process, then writes the pointer; nothing is moved. */
  setDataFolder(path: string): Promise<ShellDataFolderAnswer>;
}

/** What the page may ask of its frameless window: `close` is the window's normal close (the user's window hides to the tray, an app instance quits); `raise` brings it to the front (an agent's `onart window open`). */
export type WindowAction = 'minimize' | 'toggle-maximize' | 'close' | 'raise';

/** The window's state as the shell tells it: maximized or not. */
export interface WindowState {
  readonly maximized: boolean;
}

/** The bridge of a shell whose window has no system frame: our own «Згорнути», «Розгорнути» and «Закрити вікно» go through it. */
export interface WindowShellBridge extends ShellBridge {
  /** Minimizes, toggles maximize or closes the window; answers `{ ok: true }` or why not. */
  windowAction(action: WindowAction): Promise<ShellAnswer>;
  /** Whether the window is maximized right now; read once at mount, `onWindowState` keeps it after. */
  getWindowState(): Promise<WindowState>;
  /** Hears the window being maximized or restored; returns the function that stops listening. */
  onWindowState(listener: (state: WindowState) => void): () => void;
}

/** A question the shell asks through the page: the words are the shell's, the confirm is the page's own. */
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
 * The bridge of a shell that asks its warnings (the work a stop would lose) with the page's own confirm, so the user answers in
 * the window in front of them. A shell without these calls asks on a page of its own.
 */
export interface QuestionShellBridge extends ShellBridge {
  /**
   * Hears the shell's questions; listening tells the shell the page can ask, so a page calls it once at mount. Returns the
   * function that stops listening.
   */
  onQuestion(listener: (question: ShellQuestion) => void): () => void;
  /** Answers question `id`: true goes ahead, false backs out. */
  answerQuestion(id: number, yes: boolean): Promise<ShellAnswer>;
}

/** What the page may ask of the window's zoom: one step more or less, or 100%. */
export type ShellZoomAction = 'in' | 'out' | 'reset';

/** The window's zoom as the shell tells it; `available` is false where the shell keeps no zoom (an app instance). */
export interface ShellZoom {
  readonly available: boolean;
  /** 1 is 100%. */
  readonly factor: number;
  /** The factors a step moves through, smallest first; the shell owns the list and the settings row draws its steps from it. */
  readonly steps: readonly number[];
}

/**
 * The bridge of a shell that zooms its window (Ctrl+=, Ctrl+−, Ctrl+0 are heard by the shell itself): the settings row «Масштаб»
 * reads and steps the zoom through it, and keeps in step with a change made by a key.
 */
export interface ZoomShellBridge extends ShellBridge {
  /** The window's zoom now. */
  getZoom(): Promise<ShellZoom>;
  /** Steps the zoom and answers how it stands after. */
  zoomAction(action: ShellZoomAction): Promise<ShellZoom>;
  /** Hears the zoom change, by a key or by `zoomAction`; returns the function that stops listening. */
  onZoom(listener: (zoom: ShellZoom) => void): () => void;
}

/** The window's look as the shell holds it: what is picked, and what the system gives for «Як у системі» (its languages and whether its apps are dark). */
export interface ShellLookState {
  readonly look: Look;
  /** The system's preferred languages, most wanted first. */
  readonly languages: readonly string[];
  /** True when the system's apps theme is dark. */
  readonly dark: boolean;
}

/**
 * The bridge of a shell that keeps its window's look (`<data>/shell/look.json`): the page reads it synchronously at load (`look`, so the
 * `<head>` script paints the right theme at once), picks through `setLook` and follows every change the shell pushes.
 */
export interface LookShellBridge extends ShellBridge {
  /** The look the shell held when this page loaded; undefined where it keeps none. */
  readonly look: ShellLookState | undefined;
  /** Picks the window's look; answers the look in force, or undefined when the shell could not keep it. */
  setLook(look: Look): Promise<ShellLookState | undefined>;
  /** Hears the look change, by whatever means; returns the function that stops listening. */
  onLook(listener: (state: ShellLookState) => void): () => void;
}

/**
 * The bridge of a shell that can hide its window from screen capture (screenshots, recordings, screen sharing): the page says, at
 * mount and at every change, whether the window now shows what must not be captured.
 */
export interface CaptureShellBridge extends ShellBridge {
  /**
   * Says whether the window must be hidden from capture. Synchronous: the shell has set it when this returns. Answers whether the
   * window is protected now, so `false` after asking for `true` is a refusal.
   */
  setCaptureGuard(on: boolean): boolean;
}

/** The bridge of a shell that also opens the native open-file dialog (the transfer's import picks its file with it). */
export interface FileShellBridge extends ShellBridge {
  /** The native open-file dialog (opening in `start` when given): the chosen file, or `null` when the user cancelled. */
  pickFile(purpose: ShellFilePurpose, start?: string): Promise<string | null>;
}

const CALLS = ['startDrag', 'reveal', 'pickFolder'] as const;
const FILE_CALLS = ['pickFile'] as const;
const CAPTURE_CALLS = ['setCaptureGuard'] as const;
const LOOK_CALLS = ['setLook', 'onLook'] as const;
const ZOOM_CALLS = ['getZoom', 'zoomAction', 'onZoom'] as const;
const APP_CALLS = ['getAutostart', 'setAutostart', 'getDataFolder', 'setDataFolder'] as const;
const WINDOW_CALLS = ['windowAction', 'getWindowState', 'onWindowState'] as const;
const QUESTION_CALLS = ['onQuestion', 'answerQuestion'] as const;

/**
 * The shell's bridge, or `undefined` in a browser tab and on the phone: nothing about the shell may be
 * assumed there. Read it at the moment of use (a page never holds it), and keep the browser behaviour
 * as the fallback. A bridge that lacks one of the three calls counts as none.
 */
export function shellBridge(): ShellBridge | undefined {
  const found: unknown = Reflect.get(window, 'onartShell');
  if (typeof found !== 'object' || found === null) {
    return undefined;
  }
  const complete = CALLS.every((call) => typeof Reflect.get(found, call) === 'function');
  return complete ? (found as ShellBridge) : undefined;
}

/**
 * The bridge with the program's own settings, or `undefined` in a browser, on the phone and in a shell that is too old
 * for it: the «Застосунок» section exists only where this answers.
 */
export function appShellBridge(): AppShellBridge | undefined {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return undefined;
  }
  const complete = APP_CALLS.every((call) => typeof Reflect.get(bridge, call) === 'function');
  return complete ? (bridge as AppShellBridge) : undefined;
}

/**
 * The bridge with the open-file dialog, or `undefined` in a browser, on the phone and in a shell too old for it: an import then
 * takes the file's path typed. Read it at the moment of use, like the bridge.
 */
export function fileShellBridge(): FileShellBridge | undefined {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return undefined;
  }
  const complete = FILE_CALLS.every((call) => typeof Reflect.get(bridge, call) === 'function');
  return complete ? (bridge as FileShellBridge) : undefined;
}

/**
 * The bridge with the window's own buttons, or `undefined` in a browser and in a shell that keeps the system frame (or is too old
 * for it): the top bar draws «Згорнути» / «Розгорнути» / «Закрити вікно» and makes itself the window's drag region
 * wherever this answers, whatever the layout. Read it at the moment of use, like the bridge.
 */
export function windowShellBridge(): WindowShellBridge | undefined {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return undefined;
  }
  const complete = WINDOW_CALLS.every((call) => typeof Reflect.get(bridge, call) === 'function');
  return complete ? (bridge as WindowShellBridge) : undefined;
}

/**
 * The bridge that also carries the shell's questions, or `undefined` in a browser, on the phone and in a shell that asks on a
 * page of its own. Read it at the moment of use, like the bridge.
 */
export function questionShellBridge(): QuestionShellBridge | undefined {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return undefined;
  }
  const complete = QUESTION_CALLS.every((call) => typeof Reflect.get(bridge, call) === 'function');
  return complete ? (bridge as QuestionShellBridge) : undefined;
}

/**
 * The bridge that also carries the window's zoom, or `undefined` in a browser, on the phone and in a shell that does not zoom:
 * the row «Масштаб» is drawn only where this answers. Read it at the moment of use, like the bridge.
 */
export function zoomShellBridge(): ZoomShellBridge | undefined {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return undefined;
  }
  const complete = ZOOM_CALLS.every((call) => typeof Reflect.get(bridge, call) === 'function');
  return complete ? (bridge as ZoomShellBridge) : undefined;
}

/**
 * The bridge that also guards the window against screen capture, or `undefined` in a browser tab, on the phone and in a shell that has
 * no guard: nothing can be hidden from capture there. Read it at the moment of use, like the bridge.
 */
export function captureShellBridge(): CaptureShellBridge | undefined {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return undefined;
  }
  const complete = CAPTURE_CALLS.every((call) => typeof Reflect.get(bridge, call) === 'function');
  return complete ? (bridge as CaptureShellBridge) : undefined;
}

/**
 * The bridge that also keeps the window's look, or `undefined` in a browser, on the phone and in a shell that does not: the look is
 * then kept in the browser's own storage. Read it at the moment of use, like the bridge.
 */
export function lookShellBridge(): LookShellBridge | undefined {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return undefined;
  }
  const complete = LOOK_CALLS.every((call) => typeof Reflect.get(bridge, call) === 'function');
  return complete ? (bridge as LookShellBridge) : undefined;
}

/** What the shell tells the page about an agent's request: who, when, how long the strip stays lit, and which route. */
export interface AgentActivityEvent {
  /** The caller's name (`x-onart-agent`). */
  readonly name: string;
  /** Epoch milliseconds of the request, by the shell's clock. */
  readonly at: number;
  /** How long the strip stays lit without another request. */
  readonly ttlSec: number;
  /** The route, e.g. `POST /eval`. */
  readonly call: string;
}

/** Starts listening to a push of the shell; returns the function that stops. */
export type ShellPushSource<Event> = (listener: (event: Event) => void) => () => void;

/** The subscription member `name` of `bridge` as a {@link ShellPushSource}; undefined when it is missing (an older shell, an odd preload). */
function pushSourceOf<Event>(
  bridge: ShellBridge,
  name: string,
): ShellPushSource<Event> | undefined {
  const listen: unknown = Reflect.get(bridge, name);
  if (typeof listen !== 'function') {
    return undefined;
  }
  return (listener) => {
    const stop: unknown = Reflect.apply(listen, bridge, [listener]);
    return typeof stop === 'function'
      ? () => void Reflect.apply(stop, undefined, [])
      : () => undefined;
  };
}

/** Starts listening to the agent's requests; returns the function that stops. */
export type AgentActivitySource = ShellPushSource<AgentActivityEvent>;

/**
 * Where the strip «агент працює» hears an agent's requests: the shell's `onartShell.onAgentActivity`, only
 * where the shell says the agent API runs (`onartShell.agent`). `undefined` in a browser, in a release app and in a
 * shell too old for it. Read it at the moment of use, like the bridge.
 */
export function agentActivitySource(): AgentActivitySource | undefined {
  const bridge = shellBridge();
  return bridge === undefined || Reflect.get(bridge, 'agent') !== true
    ? undefined
    : pushSourceOf(bridge, 'onAgentActivity');
}

/**
 * Where the page hears that a download the window started (a frame's «Зберегти як…») ended badly: the shell's
 * `onartShell.onSaveFailed`. `undefined` in a browser, where the browser says so itself, and in an older shell.
 */
export function saveFailedSource(): ShellPushSource<void> | undefined {
  const bridge = shellBridge();
  return bridge === undefined ? undefined : pushSourceOf(bridge, 'onSaveFailed');
}
