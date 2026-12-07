/**
 * The ports of the shell's main process: everything the
 * logic needs from Electron or the OS, as small interfaces. `electron-ports.ts` binds them to
 * Electron; the tests bind them to the fakes in `testing/fakes.ts`. No Electron in the gate.
 */
import type { WindowWebPreferences } from './guards.ts';
import type { ShellLog } from './shell-log.ts';
import type { TrayActionId, TrayMenuItem } from './tray-menu.ts';
import type {
  DataFolderRefusalReason,
  DataFolderVerdict,
  FrameId,
  Health,
  JobId,
  MemoryActResult,
  ModelMemory,
  SystemStatus,
  UpdateWait,
} from '@onart/contracts';

/** The four folders Electron writes to; `app.setPath` moves each under the data dir. */
export type ShellPathName = 'userData' | 'sessionData' | 'crashDumps' | 'logs';

/** What the logic asks of the Electron `app` (and its default session). */
export interface AppPort {
  /** `app.setPath`; only valid before `ready`. */
  setPath(name: ShellPathName, path: string): void;
  /** `app.requestSingleInstanceLock()`: false when another instance holds it. */
  requestSingleInstanceLock(): boolean;
  /** A second instance was started (and has already exited). */
  onSecondInstance(handler: () => void): void;
  /** Resolves when Electron is ready for windows. */
  whenReady(): Promise<void>;
  /** `app.quit()`. */
  quit(): void;
  /**
   * Hears `before-quit`; calling `prevent` stops that quit (the shell stops the server
   * first, then leaves through {@link AppPort.exit}).
   */
  onBeforeQuit(handler: (prevent: () => void) => void): void;
  /** `app.exit(code)`: ends the process at once, without `before-quit` or `close` events. */
  exit(code: number): void;
  /**
   * `app.relaunch()`: starts this program again with the arguments it was started with once the
   * current process has exited (the data folder's problem box uses it, `data-folder-box.ts`). Call {@link AppPort.exit} right after.
   */
  relaunch(): void;
  /**
   * `app.commandLine.appendSwitch(name, value)`; only valid before `ready`. An instance
   * sets its Chromium switches with it; a later switch of the same name replaces an earlier one, so
   * the caller makes one call per name.
   */
  appendSwitch(name: string, value?: string): void;
  /**
   * `Menu.setApplicationMenu(null)`: no application menu, so none of its hidden accelerators
   * (Ctrl+R, Ctrl+W, Ctrl+= / Ctrl+-, F11, Ctrl+Shift+I) run in the app. Called in the main script's first
   * tick, before any window exists; a window made later has no menu bar.
   */
  removeApplicationMenu(): void;
  /** `app.setAppUserModelId(id)`: the Windows taskbar identity of this process; the Start-menu link the installer writes carries the same id. */
  setAppUserModelId(id: string): void;
  /** Opens a URL in the system browser (`shell.openExternal`). */
  openExternal(url: string): Promise<void>;
  /** Opens Explorer with `path` selected (`shell.showItemInFolder`); the bridge's «reveal». */
  showItemInFolder(path: string): void;
  /** Opens the file at `path` in the system's own viewer (`shell.openPath`); rejects with the reason when it cannot. */
  openPath(path: string): Promise<void>;
  /**
   * Installs the permission handlers of the default session: every permission request, every
   * permission check and every device-permission request is answered by `decide`, or denied.
   */
  setPermissionDecider(decide: (permission: string, requestingUrl: string) => boolean): void;
}

/** How a download ended, as Electron reports it (`done`). */
export type DownloadState = 'completed' | 'cancelled' | 'interrupted';

/** A key press of the page as the shell hears it: the physical key (`KeyboardEvent.code`) and the modifiers held. */
export interface ShellKey {
  /** The physical key, as `KeyboardEvent.code` spells it (`Equal`, `Digit0`). */
  readonly code: string;
  readonly control: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
  readonly meta: boolean;
}

/** One download the page started (`will-download`): a frame's «Зберегти як…» is an `<a download>`. */
export interface ShellDownload {
  /** The file's name, without its folder. */
  readonly name: string;
  /** The path the user chose in the save dialog; empty while none is chosen, and for a dialog he cancelled. */
  savePath(): string;
  /** The bytes received so far. */
  receivedBytes(): number;
  /** Hears the download end, once. */
  onDone(handler: (state: DownloadState) => void): void;
}

/**
 * What the taskbar button shows under the window: nothing, a bar that only moves (work whose end is unknown), or a bar filled to
 * `fraction` (0 to 1), `paused` when the work is held.
 */
export type TaskbarProgress =
  'none' | 'indeterminate' | { readonly fraction: number; readonly paused: boolean };

/** A native window as the logic sees it. */
export interface ShellWindow {
  /** Loads a page. */
  loadURL(url: string): Promise<void>;
  /** Shows the window. */
  show(): void;
  /** Shows the window without taking the keyboard focus (`showInactive`; an agent instance). */
  showInactive(): void;
  /** Gives it focus. */
  focus(): void;
  /** Restores it from the minimized state. */
  restore(): void;
  /** Whether it is minimized. */
  isMinimized(): boolean;
  /** Whether the window is gone (closed for good): every other call on it would throw. */
  isDestroyed(): boolean;
  /** Hears the page's renderer process dying (out of memory, a GPU failure), with the reason Electron gives. */
  onRendererGone(handler: (reason: string) => void): void;
  /** Hears each key press of the page before the page does; calling `prevent` keeps the page from seeing it. */
  onKeyDown(handler: (key: ShellKey, prevent: () => void) => void): void;
  /** Hears every page load that finished, whatever the page (the studio or a page of the shell's own). */
  onLoaded(handler: () => void): void;
  /** Sets the page zoom: 1 is 100 %. */
  setZoomFactor(factor: number): void;
  /** Sets what the taskbar button shows under the window. */
  setTaskbarProgress(progress: TaskbarProgress): void;
  /** Sets the colour behind the page (a hex like `#0e0e0e`): a reload then shows the look's ground, not the one the window was made with. */
  setBackgroundColor(color: string): void;
  /** Keeps the window out of screenshots, recordings and screen sharing (`setContentProtection`; on Windows the display affinity that excludes it from capture). */
  setContentProtection(on: boolean): void;
  /** Hides the window (to the tray); it stays alive and `show` brings it back. */
  hide(): void;
  /** Minimizes the window to the taskbar. */
  minimize(): void;
  /** Maximizes the window to its display's work area. */
  maximize(): void;
  /** Restores the window from the maximized state. */
  unmaximize(): void;
  /** Whether it is maximized. */
  isMaximized(): boolean;
  /**
   * The window's normal close (`BrowserWindow.close()`): the `close` event fires, so the user's
   * {@link ShellWindow.onClose} hides the window to the tray and an instance quits.
   */
  close(): void;
  /** Hears the window being maximized (`true`) or restored from it (`false`), by any means (the bar's button, a double click, Win+arrows). */
  onMaximizeChange(handler: (maximized: boolean) => void): void;
  /** Pushes `payload` to the page on `channel` (`webContents.send`); nothing happens once the window is destroyed. */
  send(channel: string, payload: unknown): void;
  /** Hears the user closing the window; calling `prevent` keeps it open. */
  onClose(handler: (prevent: () => void) => void): void;
  /** Hears `query-session-end`: Windows asks whether the session (logoff, shutdown) may end. */
  onQuerySessionEnd(handler: () => void): void;
  /**
   * Hears every navigation of any frame (`will-navigate`, `will-frame-navigate`, `will-redirect`)
   * before it happens; calling `prevent` cancels it.
   */
  onNavigate(handler: (url: string, prevent: () => void) => void): void;
  /** Hears `window.open` and `target=_blank`; the answer can only be to deny. */
  onWindowOpen(handler: (url: string) => { readonly action: 'deny' }): void;
  /** Hears every download this window's page starts (`will-download`), as it starts. */
  onDownload(handler: (download: ShellDownload) => void): void;
}

/** What a new window is made with. */
export interface WindowOptions {
  /** The window title. */
  readonly title: string;
  /** Initial width in pixels. */
  readonly width: number;
  /** Initial height in pixels. */
  readonly height: number;
  /** The hardened web preferences (`secureWebPreferences`, or `instanceWebPreferences` in an instance). */
  readonly webPreferences: WindowWebPreferences;
  /** False: the window is created hidden and shown later (`showInactive`); absent: it shows at once. */
  readonly show?: boolean;
  /** Left edge in DIP on the virtual screen; absent: the OS places the window. */
  readonly x?: number;
  /** Top edge in DIP on the virtual screen; absent: the OS places the window. */
  readonly y?: number;
  /** True: no taskbar button (an agent instance). */
  readonly skipTaskbar?: boolean;
  /** True: `width` and `height` are the page's size, not the window's outer size (an agent instance measures in it). */
  readonly useContentSize?: boolean;
  /** True: no system frame or caption bar, the thick frame kept (resize edges, Aero Snap, shadow); the page draws the window buttons. */
  readonly frameless?: boolean;
  /** The window cannot be resized below this width in DIP (the studio window, so its own window buttons never vanish with the phone layout). */
  readonly minWidth?: number;
  /** The window cannot be resized below this height in DIP. */
  readonly minHeight?: number;
  /** The colour behind the page before it paints (a hex like `#0e0e0e`); a frameless window shows no white flash. */
  readonly backgroundColor?: string;
}

/** Makes native windows. */
export interface WindowFactory {
  /** Creates a window; it shows at once unless `options.show` is false. */
  create(options: WindowOptions): ShellWindow;
}

/** What an IPC handler learns about its caller. */
export interface IpcCaller {
  /** The URL of the frame that sent the message; undefined when the frame is gone. */
  readonly senderUrl: string | undefined;
  /**
   * Starts an OS drag of `files` from the sender's page (`event.sender.startDrag` with the drag badge as its icon).
   * The paths come from the studio API, never from the page.
   */
  startDrag(files: readonly string[]): void;
}

/** `ipcMain.handle`, with the sender's URL lifted out of Electron's event. */
export interface IpcPort {
  /** Registers `handler` for `channel`; its return value answers the caller. */
  handle(channel: string, handler: (caller: IpcCaller, args: readonly unknown[]) => unknown): void;
  /**
   * Registers `handler` for `channel` as a synchronous call (`ipcRenderer.sendSync`; `event.returnValue`): only for what the page
   * needs before its first paint (the look), answered from the shell's memory and never from a file or a wait.
   */
  handleSync(
    channel: string,
    handler: (caller: IpcCaller, args: readonly unknown[]) => unknown,
  ): void;
}

/** What the tray reports back. */
export interface TrayHandlers {
  /** The user clicked the icon: show the studio. */
  readonly onOpen: () => void;
  /** The user right-clicked the icon: the menu is built fresh and popped up. */
  readonly onContextMenu: () => void;
}

/** Which of the two tray pictures to show: the one drawn for a dark taskbar (a white O) or for a light one (a near-black O). */
export type TrayImage = 'dark' | 'light';

/**
 * The OS theme of the taskbar and the tray (`nativeTheme.shouldUseDarkColorsForSystemIntegratedUI`), which is not the apps' theme,
 * and the system's motion setting.
 */
export interface ThemePort {
  /** True when the taskbar is dark now. */
  taskbarIsDark(): boolean;
  /** True when the system asks for reduced motion: the start page then shows the still wordmark and the shell does not hold for the intro. */
  prefersReducedMotion(): boolean;
  /** True when the system's apps theme is dark now (`nativeTheme.shouldUseDarkColors`): what the look's «Як у системі» is for the window and its pages. */
  appsAreDark(): boolean;
  /** The system's preferred languages, first the most wanted (`app.getPreferredSystemLanguages()`): what the look's «Як у системі» resolves over. */
  preferredLanguages(): readonly string[];
  /** `listener` hears every change of the system theme (`nativeTheme` `updated`). */
  onChange(listener: () => void): void;
}

/** The tray icon and its menu. The items come from `buildTrayMenu`. */
export interface TrayPort {
  /** Puts the icon in the tray with the picture for the taskbar's theme; there is one icon for the life of the shell. */
  create(tooltip: string, handlers: TrayHandlers, image: TrayImage): void;
  /** Swaps the picture (the user changed the system theme). */
  setImage(image: TrayImage): void;
  /** Pops up the context menu with `items`; `onSelect` hears the id of the row the user picked. */
  popUpMenu(items: readonly TrayMenuItem[], onSelect: (id: TrayActionId) => void): void;
  /** Changes the tooltip of the icon (the quit shows «stopping» there). */
  setToolTip(tooltip: string): void;
  /** Removes the tray icon (an icon left behind lingers in the notification area). */
  dispose(): void;
}

/** The system's pickers. Every question and every notice is a page in the app's own window, never a native box. */
export interface DialogPort {
  /**
   * Asks for a folder (`dialog.showOpenDialog`, `openDirectory`). Answers the chosen
   * folders: one, or none when the user cancelled.
   */
  pickFolder(options: PickFolderOptions): Promise<readonly string[]>;
  /** Asks for one existing file (`dialog.showOpenDialog`, `openFile`). Answers the chosen files: one, or none when the user cancelled. */
  pickFile(options: PickFileOptions): Promise<readonly string[]>;
}

/** A native open-file question: a folder question that lists only the files of one kind. */
export interface PickFileOptions extends PickFolderOptions {
  /** The one file kind the dialog lists: its name and extensions without the dot. */
  readonly filter: { readonly name: string; readonly extensions: readonly string[] };
}

/** A native folder question. */
export interface PickFolderOptions {
  /** The dialog title. */
  readonly title: string;
  /** The folder the dialog opens in (Electron's `defaultPath`); absent: the OS's choice. */
  readonly defaultPath?: string;
}

/**
 * The studio's API as the tray needs it: two oRPC calls over HTTP. The real
 * binding is `studio-api.ts`.
 */
export interface StudioApiPort {
  /** `system.status`; undefined when the server does not answer (down, starting, timeout). */
  status(): Promise<SystemStatus | undefined>;
  /**
   * `models.downloads`, reduced to how many files are queued or downloading (the chain of the three catalogs); undefined when the
   * server does not answer.
   */
  downloads(): Promise<number | undefined>;
  /**
   * `anonymous.status`, reduced to «a session lives» (its `active`): whether the user's anonymous session lives; undefined when the server does not answer.
   */
  anonymousActive(): Promise<boolean | undefined>;
  /** `memory.status` (the chosen set of the studio); undefined when the server does not answer. */
  memory(): Promise<ModelMemory | undefined>;
  /**
   * `jobs.get`, reduced to the share of the job's steps done (0 to 1); undefined when the job counts no steps yet or the server does not
   * answer.
   */
  jobFraction(id: JobId): Promise<number | undefined>;
  /**
   * `memory.load` of «Усе в памʼять»: every chosen part not held. Answers what started and what was refused
   * (`NO_ROOM` with its room); rejects only when the server does not answer.
   */
  loadChosen(): Promise<MemoryActResult>;
  /**
   * `memory.unload` of «Усе з памʼяті»: every engine part and the LLM (`targets: 'all'`). A part in use is
   * refused in the answer; rejects only when the server does not answer.
   */
  unloadAll(): Promise<MemoryActResult>;
  /**
   * `frames.get`, reduced to the Windows path of the frame's image file (the reveal's source
   * of file paths). Undefined for an unknown frame; rejects when the server does not answer.
   */
  framePath(id: FrameId): Promise<string | undefined>;
  /**
   * `frames.dragFile`, reduced to the Windows path of the file an OS drag hands out: a normal frame's own image;
   * a frame of the anonymous session is written plain under the session's `drag` folder by the studio. Undefined for an
   * unknown frame; rejects when the server does not answer.
   */
  dragPath(id: FrameId): Promise<string | undefined>;
  /**
   * `settings.dataFolderCheck`: the server's verdict on a folder as the app's data folder.
   * The shell asks right before it writes the pointer; rejects when the server does not answer.
   */
  dataFolderCheck(path: string): Promise<DataFolderVerdict>;
  /**
   * `system.switchDataFolder`: the server serves `path` from now on, in the same process; the old folder is back in force when the
   * new one does not open (`failed`). A server whose answer never came (a timeout, a dropped connection) is `unanswered`: it may
   * have switched all the same.
   */
  switchDataFolder(path: string): Promise<SwitchAnswer>;
  /**
   * `update.status`, reduced to why the studio is stopping once its act says `stopping`: the installer's file name once the «Оновити»
   * act has handed the studio over (in the updates folder, checked, the copies taken), or `other-copy` when it stops to make way for
   * the other copy of Onart; undefined while it does not stop or when the server does not answer.
   */
  updateStop(): Promise<UpdateStop | undefined>;
  /**
   * `system.shutdown` with reason `other-copy`, asked of the studio on the port (the other copy's): never forced, and refused while
   * that studio works. Answers whether it will stop, or why not.
   */
  makeWay(): Promise<MakeWayAnswer>;
}

/** Why the studio is stopping, as the shell hears it. */
export type UpdateStop =
  { readonly kind: 'installer'; readonly name: string } | { readonly kind: 'other-copy' };

/** What the other copy's studio is held by, when it refuses to stop: the kinds of work (`update.status` words), each once. */
export type CloseRefusal =
  | { readonly kind: 'busy'; readonly holds: readonly UpdateWait['kind'][] }
  | { readonly kind: 'anonymous' }
  | { readonly kind: 'unanswered' };

/** What asking the other copy to stop came to. */
export type MakeWayAnswer =
  { readonly ok: true } | { readonly ok: false; readonly refusal: CloseRefusal };

/** Starts the installer of an update (the real binding is `installer-runner.ts`; tests record the calls). */
export interface InstallerPort {
  /** Starts `file` with `args`, detached and hidden, and resolves once it runs; rejects when it cannot be started. */
  start(file: string, args: readonly string[]): Promise<void>;
}

/** What `system.switchDataFolder` came to: the studio serves the folder, why it still serves the old one, or no answer at all. */
export type SwitchAnswer =
  | { readonly ok: true }
  | {
      readonly ok: false;
      /**
       * `busy`: work or a session is under way; `invalid`: the server's judge refused (`why`); `failed`: the folder did not open and
       * the old one is back in force; `unanswered`: no answer came, so which folder the server serves is not known.
       */
      readonly reason: 'busy' | 'invalid' | 'failed' | 'unanswered';
      readonly why?: DataFolderRefusalReason;
    };

/**
 * The look for the data folder at start-up, synchronous: it runs in the main script's
 * first tick, before Chromium fixes its profile folder and reads its switches (a folder set
 * after an `await` is too late, and Electron writes `%APPDATA%\<name>`). The real binding is
 * `data-folder-files.ts` `nodeDataFolderLook`; tests use the fake's `look`.
 */
export interface DataFolderLookPort {
  /** The user's home folder (`%USERPROFILE%`): where a fresh install puts its root, `<home>\Onart`. */
  readonly home: string;
  /** The text of `file`; undefined when it does not exist; throws on any other failure. */
  readText(file: string): string | undefined;
  /** Whether `path` is an existing folder; throws when it cannot be checked. */
  isFolder(path: string): boolean;
  /** Creates `path` and any missing parents; nothing happens when it exists. */
  makeFolder(path: string): void;
}

/**
 * The shell's own files under the data folder: the data folder's pointer, the agent API's files and the window's
 * zoom. The real binding is `data-folder-files.ts` (`node:fs`, tested on temp dirs); tests use an in-memory fake.
 */
export interface DataFolderFilesPort {
  /** Creates `path` and any missing parents; nothing happens when it exists. */
  makeFolder(path: string): Promise<void>;
  /** Writes `file` whole through a temp file in the same folder and a rename, so a crash never half-writes it. */
  writeAtomic(file: string, text: string): Promise<void>;
  /** The text of `file`; undefined when it does not exist; rejects on any other failure. */
  readText(file: string): Promise<string | undefined>;
  /** Whether `file` exists, whatever its size (it is never read); rejects on any failure other than a missing file. */
  exists(file: string): Promise<boolean>;
}

/** The files a save of the window leaves wherever the user chose (outside the data folder). The real binding is `saved-files.ts`. */
export interface SavedFilesPort {
  /** Deletes `file` when it is a regular file of 0 bytes and nothing else; true when it did. A file that holds anything stays. */
  removeIfEmpty(file: string): Promise<boolean>;
}

/** The OS login item, i.e. autostart (packaged builds only; made by `createLoginItem`). */
export interface LoginItemPort {
  /** Whether the OS starts the app at login. The OS setting is the source of truth. */
  isEnabled(): boolean;
  /** Turns autostart on or off. */
  setEnabled(enabled: boolean): void;
}

/**
 * The Electron login-item calls as they are. Nothing here decides anything:
 * `login-item.ts` `createLoginItem` refuses an unpackaged app before it calls them. The real
 * binding is in `electron-ports.ts`; a fake records the calls.
 */
export interface LoginItemOsPort {
  /** `app.isPackaged`: false in a dev run and in every test. */
  readonly packaged: boolean;
  /**
   * `app.getLoginItemSettings({ args })`: `openAtLogin` is whether the Run entry with these start
   * arguments exists; `willLaunch` (`executableWillLaunchAtLogin`) is false also when the user
   * switched the entry off in Windows Settings > Startup apps or Task Manager.
   */
  readLogin(args: readonly string[]): {
    readonly openAtLogin: boolean;
    readonly willLaunch: boolean;
  };
  /** `app.setLoginItemSettings({ openAtLogin, args })`: writes or removes the OS entry under the current app id. */
  setOpenAtLogin(enabled: boolean, args: readonly string[]): void;
}

/** What one launcher run left behind. */
export interface LauncherRun {
  /** The launcher's exit code; null when the run was ended (timeout) or never started. */
  readonly exitCode: number | null;
  /** Everything the launcher printed on stdout: one JSON object, or nothing. */
  readonly stdout: string;
  /** What it printed on stderr (one human line), or why it could not be started. */
  readonly stderr: string;
  /** True when the run hit its time limit and the runner ended the launcher. */
  readonly timedOut: boolean;
}

/**
 * Runs the server launcher (`up`, `down`, `status`) on the bundled Node 26, never on Electron's own
 * Node. The real binding is `launcher-runner.ts`.
 */
export interface LauncherRunnerPort {
  /**
   * Runs one launcher command to its end, or until `timeoutMs` passes: then it ends the launcher
   * (only the child it started) and answers `timedOut`.
   */
  run(
    command: 'up' | 'down' | 'status' | 'reap',
    args: readonly string[],
    timeoutMs: number,
  ): Promise<LauncherRun>;
}

/** Asks the studio's `/health`. */
export interface HealthPort {
  /** What an Onart server answers, or undefined for no answer, a 503 `starting` or any other program. */
  check(): Promise<Health | undefined>;
}

/** Reads the end of the server's console log. */
export interface LogTailPort {
  /** The last lines of the text file at `file`; an empty string when it cannot be read. */
  tail(file: string): Promise<string>;
}

/**
 * What the launcher's record says about the server: `absent` = no record, i.e. any orderly stop is over (`onart down`,
 * the tray, the launcher's `down`: they remove it only after the server exited); `alive` = a record whose process still lives
 * (a stop under way, a hung server, or a look that failed: never a reason to start another one); `dead` = a record whose process is
 * gone or is another program's now: a crash.
 */
export type RecordState = 'absent' | 'alive' | 'dead';

/** The launcher's record of a running studio (`<data>/run/studio.pid`) and the process it names. */
export interface RunRecordPort {
  /** The record's state now; see {@link RecordState}. */
  state(): Promise<RecordState>;
  /**
   * The port the studio listens on now: the record's `port` while its process lives, else undefined. A studio that moves its port
   * while it runs rewrites the record, so this is where the shell learns of the move.
   */
  livePort(): Promise<number | undefined>;
}

/** What of ours can still run after a stop: the backend, ComfyUI, the assistant's llama-server, the agent server. */
export type LeftoverKind = 'studio' | 'engine' | 'assistant' | 'agent-server';

/** One process of ours that still runs, by its record; `pid` is undefined when the record is there but cannot be read now. */
export interface Leftover {
  readonly kind: LeftoverKind;
  readonly pid: number | undefined;
}

/** The one check of «everything of ours has stopped» (`leftovers.ts`): the records under `<data>/run` and the processes they name. */
export interface LeftoversPort {
  /** What still runs; empty when nothing of ours does. */
  find(): Promise<readonly Leftover[]>;
}

/**
 * The record of this shell for the studio's RAM figures (`<data>/run/shell.json`): the server counts the shell's processes as the
 * studio's own by it. A record of a process that is gone matches nothing, so a missed clear costs nothing.
 */
export interface ShellRecordPort {
  /** Records this process (PID, start time, image) once the shell is up; resolves when the file is written. */
  write(): Promise<void>;
  /** Writes `null` at an orderly quit; waits for a write still under way. */
  clear(): Promise<void>;
}

/** A page the shell puts in its window: a complete HTML document and the window title. */
export interface ShellPage {
  readonly title: string;
  /** A full HTML document that loads nothing from outside. */
  readonly html: string;
}

/** All the ports of the shell. */
export interface ShellPorts {
  readonly app: AppPort;
  readonly windows: WindowFactory;
  readonly ipc: IpcPort;
  /** The launcher on the bundled Node 26. */
  readonly launcher: LauncherRunnerPort;
  /** The studio's `/health`. */
  readonly health: HealthPort;
  /** The server's console log. */
  readonly logs: LogTailPort;
  /** The launcher's run record, so the crash watch can tell a stop on purpose from a crash; absent: every death is a crash. */
  readonly record?: RunRecordPort | undefined;
  /** The check of what of ours still runs after a stop, read by the quit; absent: a quit checks nothing (an app instance, a test of something else). */
  readonly leftovers?: LeftoversPort | undefined;
  /** This shell's record for the studio's RAM figures; absent: none is written (an app instance, a test of something else). */
  readonly shellRecord?: ShellRecordPort | undefined;
  /** Runs the installer of an update; absent (a dev run, an app instance, a test of something else): no update is handed over. */
  readonly installer?: InstallerPort | undefined;
  /** The tray icon and its menu. */
  readonly tray: TrayPort;
  /** The taskbar's theme, which picks the tray's picture. */
  readonly theme: ThemePort;
  /** The system's folder picker. */
  readonly dialogs: DialogPort;
  /** `system.status`, `memory.status`, `memory.load` and `memory.unload`. */
  readonly api: StudioApiPort;
  /** The pointer file and the data folders. */
  readonly files: DataFolderFilesPort;
  /** The files a save of the window left (the empty file of a broken download). */
  readonly saved: SavedFilesPort;
  /** The shell's own log, `<data>/shell/logs/main.log`. */
  readonly log: ShellLog;
  /** Autostart: `createLoginItem`'s answer, absent in a dev run (packaged builds only). */
  readonly loginItem?: LoginItemPort | undefined;
  /** Time for the attach wait and the idle quit of an agent instance; required by `--instance`. */
  readonly clock?: ClockPort | undefined;
  /** The displays, to place an instance's window off screen; required by `--instance`. */
  readonly screen?: ScreenPort | undefined;
  /**
   * Starts the agent API. Present only in the dev shell: `main.ts` builds it behind
   * the dev bundle's constant and `!app.isPackaged`; a release shell has none, so nothing can start the API.
   */
  readonly agent?: AgentHostPort | undefined;
}

/** Time as the instance logic needs it; the real one is `clock.ts` `systemClock`, tests move a fake. */
export interface ClockPort {
  /** Epoch milliseconds. */
  now(): number;
  /** Resolves after `ms`. */
  sleep(ms: number): Promise<void>;
  /** Calls `tick` every `ms` until the returned function is called; the timer never keeps the process alive. */
  every(ms: number, tick: () => void): () => void;
}

/** One display's bounds in DIP on the virtual screen (`screen.getAllDisplays()`). */
export interface DisplayBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The displays; Electron's `screen` is usable only after `ready`. */
export interface ScreenPort {
  /** Every display's bounds now. */
  displays(): readonly DisplayBounds[];
  /** The primary display's work area (the screen without the taskbar), where a new window is placed. */
  primaryWorkArea(): DisplayBounds;
}

/** What the shell hands the agent API when it starts it for a window. */
export interface AgentHostInput {
  /** The studio window the API looks at; the binding resolves its `BrowserWindow`. */
  readonly window: ShellWindow;
  /** `127.0.0.1` port to listen on. */
  readonly port: number;
  /** `lead`: slot 0, look routes only. `agent`: slots 1-9, everything. */
  readonly tier: 'lead' | 'agent';
  /** `lead`, or the instance name. */
  readonly name: string;
  /** 0 for the user's window, 1-9 for an instance. */
  readonly slot: number;
  /** The data dir; the log routes read fixed files below it. */
  readonly dataDir: string;
  /** The build id of this bundle. */
  readonly build: string;
  /** The studio's origin now (it can change after a restart). */
  readonly studioUrl: () => string;
  /**
   * Whether the studio this window shows may hold an anonymous session: the look routes that read the
   * window are refused on the user's window while it answers true. The user's window passes `anonymous.status` (an answer
   * it cannot get counts as true); an instance of an agent's own studio, never.
   */
  readonly sessionLives: () => Promise<boolean>;
  /** The token every request but `/health` carries. */
  readonly token: string;
  /** The owner token for reload and quit on the user's window; absent: they are refused there. */
  readonly ownerToken?: string;
  /** The orderly quit of the shell (`/quit`): in an instance it leaves the studio running. */
  readonly quit: () => void;
  /** The content size to emulate because the window cannot be that large on this display. */
  readonly emulate?: { readonly width: number; readonly height: number };
  /** The shell's own log: the API writes its refusals and errors to it. */
  readonly log?: ShellLog;
}

/** A running agent API as the shell sees it. */
export interface AgentHostHandle {
  /** Epoch milliseconds of the last authorized request; 0 before any (the idle quit reads it). */
  lastRequestAt(): number;
  /** Stops listening and detaches the DevTools door; the shell calls it before it exits. */
  stop(): Promise<void>;
}

/** Starts the agent API. The real binding is `electron-agent.ts` `electronAgentHost`. */
export interface AgentHostPort {
  /** Starts the server for `input`; rejects when the port is taken or the options are unsafe. */
  start(input: AgentHostInput): Promise<AgentHostHandle>;
}

/** A rectangle: x, y, width and height, in DIP for the window and in CSS pixels for the page. */
export interface AgentRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How the window stands: on screen, minimized, or hidden to the tray. */
export type AgentWindowMode = 'visible' | 'minimized' | 'hidden';

/** The displays as the agent API's window placement needs them. */
export interface AgentDisplays {
  /** Every display's bounds in DIP on the virtual screen. */
  readonly all: readonly DisplayBounds[];
  /** The primary display's bounds. */
  readonly primary: DisplayBounds;
}

/** What the agent API reads of the window before it captures or reports. */
export interface AgentWindowState {
  readonly mode: AgentWindowMode;
  /** Whether the window has the keyboard focus (an inactive off-screen agent window has not). */
  readonly focused: boolean;
  /** The outer bounds in DIP. */
  readonly bounds: AgentRect;
  /** The content area in DIP. */
  readonly contentSize: { readonly width: number; readonly height: number };
  /** The device scale factor of the window (`--scale` in agent instances). */
  readonly scaleFactor: number;
  /** The size in DIP of the display the window sits on (a window cannot be larger). */
  readonly display: { readonly width: number; readonly height: number };
}

/** What the page's `webContents` reports to the agent API's event ring. */
export type AgentPageEvent =
  | { readonly kind: 'load'; readonly url: string }
  | { readonly kind: 'navigate'; readonly url: string }
  | { readonly kind: 'render-gone'; readonly reason: string }
  | { readonly kind: 'unresponsive' }
  | { readonly kind: 'responsive' };

/** An agent request, as the page's strip «агент працює» hears it (preload event). */
export interface AgentActivity {
  /** The caller's name (`x-onart-agent`; `anon` for a look route without one). */
  readonly name: string;
  /** Epoch milliseconds of the request. */
  readonly at: number;
  /** How long the strip stays lit without another request. */
  readonly ttlSec: number;
  /** The route, e.g. `POST /eval`. */
  readonly call: string;
}

/**
 * The studio window and its page as the agent API needs them: one method per
 * Electron call, no logic. The real binding is `electron-agent.ts` (checked live); tests
 * use `fakeAgentWindow`. Nothing here shows or focuses the window except {@link AgentPort.showInactive}.
 */
export interface AgentPort {
  /** The window's state now; read again before and after every capture. */
  state(): AgentWindowState;
  /** `showInactive()`: shows the window without taking the focus. */
  showInactive(): void;
  /** `minimize()`. */
  minimize(): void;
  /** `setPosition(x, y)`: moves the window, its size stays (`rig show` / `hide`). */
  moveTo(x: number, y: number): void;
  /** `screen.getAllDisplays()` and `getPrimaryDisplay()`, bounds in DIP. */
  displays(): AgentDisplays;
  /** `webContents.invalidate()`: asks for a new frame. */
  invalidate(): void;
  /**
   * `webContents.capturePage(rect)` as PNG bytes; `rect` is in DIP. An empty array means the surface
   * was not available (a minimized or occluded window), and so does a rejection.
   */
  capturePage(rect?: AgentRect): Promise<Uint8Array>;
  /** `setContentSize`. */
  setContentSize(width: number, height: number): void;
  /** `webContents.executeJavaScript(code, true)`; the value is whatever the page returns. */
  executeJavaScript(code: string): Promise<unknown>;
  /** `webContents.reload()`. */
  reload(): void;
  /** Hears the page's load, navigation, crash and hang events. */
  onPageEvent(handler: (event: AgentPageEvent) => void): void;
  /** Sends the strip its event over the preload channel; the page never learns a URL or a token. */
  notifyActivity(activity: AgentActivity): void;
  /** The orderly quit (`installQuit(...).request()`); an agent instance's quit leaves the studio running. */
  requestQuit(): void;
}

/**
 * The DevTools protocol door: `webContents.debugger`, in-process, never a remote
 * debugging port. The real binding is `electron-agent.ts`; tests use `fakeDebugger`.
 */
export interface DebuggerPort {
  /** `debugger.attach('1.3')`; rejects when another debugger holds the page. */
  attach(): Promise<void>;
  /** `debugger.detach()`. */
  detach(): void;
  /** `debugger.isAttached()`. */
  isAttached(): boolean;
  /** `debugger.sendCommand`; rejects with an `Error` whose message is the protocol's. */
  send(method: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  /** Hears every protocol event (`debugger` `message`). */
  onEvent(handler: (method: string, params: unknown) => void): void;
  /** Hears the debugger going away (`detach`: the render process was lost, DevTools took it). */
  onDetach(handler: (reason: string) => void): void;
}
