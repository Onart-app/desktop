/**
 * The fake window of the shell's tests: it records its calls, lets a test fire the page's
 * navigations and the user's close, and acts like Electron's window for maximize and minimize
 * Only test files import this file.
 */
import type {
  DownloadState,
  ShellDownload,
  ShellKey,
  ShellWindow,
  TaskbarProgress,
  WindowOptions,
} from '../ports.ts';

/** What the window buttons do to the window and what the window pushes back. */
interface FakeWindowControls {
  /** Maximized by `maximize()` (or {@link FakeWindowControls.emitMaximize}) and not restored since. */
  maximized: boolean;
  /** What `send` pushed to the page, in order. */
  readonly sent: { readonly channel: string; readonly payload: unknown }[];
  /** The OS maximizes (`true`) or restores (`false`) the window by itself (a double click on the bar, Win+arrows): fires the handler. */
  emitMaximize(maximized: boolean): void;
}

/** A window that records its calls and lets a test fire the page's navigations. */
export interface FakeWindow extends ShellWindow, FakeWindowControls {
  readonly options: WindowOptions;
  /** URLs passed to `loadURL`. */
  readonly loaded: string[];
  /** Every call that changes the window, in order. */
  readonly calls: string[];
  minimized: boolean;
  /** Hidden by `hide()` and not shown since. */
  hidden: boolean;
  /** The window is gone: set it, and `isDestroyed()` answers true. */
  destroyed: boolean;
  /** Every factor `setZoomFactor` was given, in order. */
  readonly zooms: number[];
  /** Every state `setTaskbarProgress` was given, in order. */
  readonly progress: TaskbarProgress[];
  /** Every state `setContentProtection` was given, in order. */
  readonly protections: boolean[];
  /** Every colour `setBackgroundColor` was given, in order. */
  readonly backgrounds: string[];
  /** The page's renderer dies with `reason`. */
  rendererGone(reason: string): void;
  /** The page presses `key`; true when the shell kept the page from seeing it. */
  pressKey(key: Partial<ShellKey> & { readonly code: string }): boolean;
  /** A page load finished. */
  finishLoad(): void;
  /** The user closes the window; true when the handler kept it open. */
  userClose(): boolean;
  /** Windows asks whether the session may end. */
  querySessionEnd(): void;
  /** The page navigates to `url`; true when the guard cancelled it. */
  navigateTo(url: string): boolean;
  /** The page calls `window.open(url)`; the handler's answer, or undefined when none is installed. */
  windowOpen(url: string): { readonly action: 'deny' } | undefined;
  /** The page starts a download; `end` finishes it in `state` (the dialog's path, the bytes received so far). */
  startDownload(save: { name: string; savePath: string; bytes: number }): {
    end(state: DownloadState): void;
  };
}

/** The part of the window that {@link fakeControls} makes. */
type Controls = FakeWindowControls &
  Pick<ShellWindow, 'maximize' | 'unmaximize' | 'isMaximized' | 'onMaximizeChange' | 'send'>;

/** The maximize state, its events and the pushes of a window; `calls` is the owning window's log. */
const fakeControls = (calls: string[]): Controls => {
  let change: ((maximized: boolean) => void) | undefined;
  const controls: Controls = {
    maximized: false,
    sent: [],
    maximize: () => {
      calls.push('maximize');
      controls.emitMaximize(true);
    },
    unmaximize: () => {
      calls.push('unmaximize');
      controls.emitMaximize(false);
    },
    isMaximized: () => controls.maximized,
    onMaximizeChange: (handler) => {
      change = handler;
    },
    emitMaximize: (maximized) => {
      controls.maximized = maximized;
      change?.(maximized);
    },
    send: (channel, payload) => {
      controls.sent.push({ channel, payload });
    },
  };
  return controls;
};

/** The page `window` loaded last, decoded; '' while it loaded none or a page of the studio. */
export const lastPageOf = (window: FakeWindow | undefined): string =>
  decodeURIComponent(window?.loaded.at(-1)?.replace(/^data:[^,]*,/, '') ?? '');

/** A page that does not load (a stopped dev server) rejects, as Electron's `loadURL` does. */
const loadOutcome = (url: string, failLoads: readonly string[]): Promise<void> =>
  failLoads.includes(url)
    ? Promise.reject(new Error(`ERR_CONNECTION_REFUSED ${url}`))
    : Promise.resolve();

/** The page's downloads: `onDownload` registers the shell's handler, `startDownload` plays one for it. */
const fakeDownloads = (): Pick<FakeWindow, 'onDownload' | 'startDownload'> => {
  const handlers: ((download: ShellDownload) => void)[] = [];
  return {
    onDownload: (handler) => {
      handlers.push(handler);
    },
    startDownload: (save) => {
      const done: ((state: DownloadState) => void)[] = [];
      const download: ShellDownload = {
        name: save.name,
        savePath: () => save.savePath,
        receivedBytes: () => save.bytes,
        onDone: (handler) => {
          done.push(handler);
        },
      };
      for (const handler of handlers) handler(download);
      return {
        end: (state) => {
          for (const handler of done) handler(state);
        },
      };
    },
  };
};

/** What the page itself does to the shell: its renderer dies, it presses keys, a load finishes; and the zoom the shell sets on it. */
const fakePageEvents = (): Pick<
  FakeWindow,
  | 'zooms'
  | 'backgrounds'
  | 'protections'
  | 'setContentProtection'
  | 'setBackgroundColor'
  | 'setZoomFactor'
  | 'onRendererGone'
  | 'rendererGone'
  | 'onKeyDown'
  | 'pressKey'
  | 'onLoaded'
  | 'finishLoad'
> => {
  let rendererDied: ((reason: string) => void) | undefined;
  const keys: ((key: ShellKey, prevent: () => void) => void)[] = [];
  const loaded: (() => void)[] = [];
  const zooms: number[] = [];
  const backgrounds: string[] = [];
  const protections: boolean[] = [];
  return {
    zooms,
    backgrounds,
    protections,
    setContentProtection: (on) => {
      protections.push(on);
    },
    setBackgroundColor: (color) => {
      backgrounds.push(color);
    },
    setZoomFactor: (factor) => {
      zooms.push(factor);
    },
    onRendererGone: (handler) => {
      rendererDied = handler;
    },
    rendererGone: (reason) => {
      rendererDied?.(reason);
    },
    onKeyDown: (handler) => {
      keys.push(handler);
    },
    pressKey: (key) => {
      let prevented = false;
      const press: ShellKey = { control: false, shift: false, alt: false, meta: false, ...key };
      for (const handler of keys) {
        handler(press, () => {
          prevented = true;
        });
      }
      return prevented;
    },
    onLoaded: (handler) => {
      loaded.push(handler);
    },
    finishLoad: () => {
      for (const handler of loaded) handler();
    },
  };
};

/** The page's navigations and `window.open` calls: `onNavigate` and `onWindowOpen` register the shell's handlers, the others play the page. */
const fakeNavigation = (): Pick<
  FakeWindow,
  'onNavigate' | 'onWindowOpen' | 'navigateTo' | 'windowOpen'
> => {
  const navigate: ((url: string, prevent: () => void) => void)[] = [];
  let open: ((url: string) => { readonly action: 'deny' }) | undefined;
  return {
    onNavigate: (handler) => {
      navigate.push(handler);
    },
    onWindowOpen: (handler) => {
      open = handler;
    },
    navigateTo: (url) => {
      let prevented = false;
      const prevent = (): void => {
        prevented = true;
      };
      for (const handler of navigate) handler(url, prevent);
      return prevented;
    },
    windowOpen: (url) => open?.(url),
  };
};

/** A fresh {@link FakeWindow}; `noLoad` are the URLs whose `loadURL` rejects. */
export const fakeWindow = (options: WindowOptions, noLoad: readonly string[] = []): FakeWindow => {
  let closing: ((prevent: () => void) => void) | undefined;
  let sessionQuery: (() => void) | undefined;
  const calls: string[] = [];
  // One object in the end: the controls' closures and the window's own methods share its `maximized` and `calls`.
  const rest: Omit<
    FakeWindow,
    | keyof Controls
    | keyof ReturnType<typeof fakeDownloads>
    | keyof ReturnType<typeof fakePageEvents>
    | keyof ReturnType<typeof fakeNavigation>
  > = {
    options,
    loaded: [],
    calls,
    minimized: false,
    hidden: false,
    progress: [],
    setTaskbarProgress: (progress) => {
      window.progress.push(progress);
    },
    loadURL: (url) => {
      window.calls.push('loadURL');
      window.loaded.push(url);
      return loadOutcome(url, noLoad);
    },
    show: () => {
      window.calls.push('show');
      window.hidden = false;
    },
    hide: () => {
      window.calls.push('hide');
      window.hidden = true;
    },
    minimize: () => {
      window.calls.push('minimize');
      window.minimized = true;
    },
    close: () => {
      window.calls.push('close');
      window.userClose();
    },
    onClose: (handler) => {
      closing = handler;
    },
    onQuerySessionEnd: (handler) => {
      sessionQuery = handler;
    },
    userClose: () => {
      let prevented = false;
      closing?.(() => {
        prevented = true;
      });
      return prevented;
    },
    querySessionEnd: () => {
      sessionQuery?.();
    },
    showInactive: () => {
      window.calls.push('showInactive');
      window.hidden = false;
    },
    focus: () => {
      window.calls.push('focus');
    },
    restore: () => {
      window.calls.push('restore');
      window.minimized = false;
    },
    isMinimized: () => window.minimized,
    destroyed: false,
    isDestroyed: () => window.destroyed,
  };
  const window: FakeWindow = Object.assign(
    fakeControls(calls),
    fakeDownloads(),
    { ...fakePageEvents(), ...fakeNavigation() },
    rest,
  );
  return window;
};
