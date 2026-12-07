/**
 * The ports bound to Electron (the only file besides `main.ts` and `preload.ts` that imports it).
 * No logic lives here: each method is one Electron call, so the gate runs without Electron and
 * the manual smoke covers this file. Every decision is made in the files that take the ports.
 */
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  screen,
  session,
  shell,
  systemPreferences,
} from 'electron';

import { optional } from './optional.ts';
import { syncAnswer } from './sync-answer.ts';

import type { NativeImage, WebContents, WebPreferences } from 'electron';

import type { TaskbarIdentity } from './app-identity.ts';
import type { WindowWebPreferences } from './guards.ts';
import type { TrayIcons } from './resources.ts';
import type {
  AppPort,
  DialogPort,
  IpcPort,
  LoginItemOsPort,
  ScreenPort,
  ShellDownload,
  ShellPorts,
  ShellWindow,
  TaskbarProgress,
  ThemePort,
  TrayImage,
  TrayPort,
  WindowFactory,
} from './ports.ts';

/** Electron's `app`, its default session and the system browser. */
const electronApp = (): AppPort => ({
  setPath: (name, path) => {
    app.setPath(name, path);
  },
  requestSingleInstanceLock: () => app.requestSingleInstanceLock(),
  onSecondInstance: (handler) => {
    app.on('second-instance', handler);
  },
  whenReady: () => app.whenReady(),
  quit: () => {
    app.quit();
  },
  onBeforeQuit: (handler) => {
    app.on('before-quit', (event) => {
      handler(() => {
        event.preventDefault();
      });
    });
  },
  exit: (code) => {
    app.exit(code);
  },
  relaunch: () => {
    app.relaunch();
  },
  appendSwitch: (name, value) => {
    if (value === undefined) app.commandLine.appendSwitch(name);
    else app.commandLine.appendSwitch(name, value);
  },
  removeApplicationMenu: () => {
    Menu.setApplicationMenu(null);
  },
  setAppUserModelId: (id) => {
    app.setAppUserModelId(id);
  },
  openExternal: (url) => shell.openExternal(url),
  showItemInFolder: (path) => {
    shell.showItemInFolder(path);
  },
  openPath: async (path) => {
    // `shell.openPath` resolves with a message when it fails, an empty string when it worked.
    const failure = await shell.openPath(path);
    if (failure !== '') throw new Error(failure);
  },
  setPermissionDecider: (decide) => {
    const { defaultSession } = session;
    defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
      callback(decide(permission, details.requestingUrl));
    });
    defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) =>
      decide(permission, requestingOrigin),
    );
    defaultSession.setDevicePermissionHandler(() => false);
  },
});

/** Hears the downloads of one window's page: the session is shared by every window, so only those whose source is `webContents`. */
const hearDownloads = (
  webContents: WebContents,
  handler: (download: ShellDownload) => void,
): void => {
  webContents.session.on('will-download', (_event, item, source) => {
    if (source !== webContents) return;
    handler({
      name: item.getFilename(),
      savePath: () => item.getSavePath(),
      receivedBytes: () => item.getReceivedBytes(),
      onDone: (done) => {
        item.once('done', (_done, state) => {
          done(state);
        });
      },
    });
  });
};

/** What `webContents` tells about the page itself: its renderer dying, its loads, its keys, and its zoom. */
const pageEvents = (
  webContents: WebContents,
): Pick<ShellWindow, 'onRendererGone' | 'onKeyDown' | 'onLoaded' | 'setZoomFactor'> => ({
  onRendererGone: (handler) => {
    webContents.on('render-process-gone', (_event, details) => {
      handler(details.reason);
    });
  },
  onKeyDown: (handler) => {
    webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const { code, control, shift, alt, meta } = input;
      handler({ code, control, shift, alt, meta }, () => {
        event.preventDefault();
      });
    });
  },
  onLoaded: (handler) => {
    webContents.on('did-finish-load', () => {
      handler();
    });
  },
  setZoomFactor: (factor) => {
    webContents.setZoomFactor(factor);
  },
});

/** Draws `progress` on the window's taskbar button: none clears it, indeterminate only moves, a fraction fills (held when paused). */
const drawTaskbarProgress = (window: BrowserWindow, progress: TaskbarProgress): void => {
  if (progress === 'none') window.setProgressBar(-1);
  else if (progress === 'indeterminate') window.setProgressBar(1, { mode: 'indeterminate' });
  else window.setProgressBar(progress.fraction, { mode: progress.paused ? 'paused' : 'normal' });
};

/** What a window paints besides its page: the taskbar button's progress, the colour behind the page and whether capture sees it. */
const windowPaint = (
  window: BrowserWindow,
): Pick<ShellWindow, 'setTaskbarProgress' | 'setBackgroundColor' | 'setContentProtection'> => ({
  setTaskbarProgress: (progress) => {
    drawTaskbarProgress(window, progress);
  },
  setBackgroundColor: (color) => {
    window.setBackgroundColor(color);
  },
  setContentProtection: (on) => {
    window.setContentProtection(on);
  },
});

/** A `BrowserWindow` seen through {@link ShellWindow}. */
const electronWindow = (window: BrowserWindow): ShellWindow => {
  const { webContents } = window;
  return {
    loadURL: (url) => window.loadURL(url),
    show: () => {
      window.show();
    },
    showInactive: () => {
      window.showInactive();
    },
    focus: () => {
      window.focus();
    },
    restore: () => {
      window.restore();
    },
    isMinimized: () => window.isMinimized(),
    isDestroyed: () => window.isDestroyed(),
    ...windowPaint(window),
    ...pageEvents(webContents),
    hide: () => {
      window.hide();
    },
    minimize: () => {
      window.minimize();
    },
    maximize: () => {
      window.maximize();
    },
    unmaximize: () => {
      window.unmaximize();
    },
    isMaximized: () => window.isMaximized(),
    close: () => {
      window.close();
    },
    onMaximizeChange: (handler) => {
      window.on('maximize', () => {
        handler(true);
      });
      window.on('unmaximize', () => {
        handler(false);
      });
    },
    send: (channel, payload) => {
      if (!window.isDestroyed()) webContents.send(channel, payload);
    },
    onClose: (handler) => {
      window.on('close', (event) => {
        handler(() => {
          event.preventDefault();
        });
      });
    },
    onQuerySessionEnd: (handler) => {
      window.on('query-session-end', () => {
        handler();
      });
    },
    onNavigate: (handler) => {
      const listener = (event: { readonly url: string; preventDefault(): void }): void => {
        handler(event.url, () => {
          event.preventDefault();
        });
      };
      webContents.on('will-navigate', listener);
      webContents.on('will-frame-navigate', listener);
      webContents.on('will-redirect', listener);
    },
    onWindowOpen: (handler) => {
      webContents.setWindowOpenHandler(({ url }) => handler(url));
    },
    onDownload: (handler) => {
      hearDownloads(webContents, handler);
    },
  };
};

/** The `BrowserWindow` behind each {@link ShellWindow} made here (read by the agent API's binding). */
const browserWindows = new WeakMap<ShellWindow, BrowserWindow>();

/** The `BrowserWindow` behind `window`; undefined for a window this module did not make. */
export const browserWindowOf = (window: ShellWindow): BrowserWindow | undefined =>
  browserWindows.get(window);

/** {@link WindowWebPreferences} as Electron's: `additionalArguments` copied into the mutable array it wants. */
const preferencesOf = (preferences: WindowWebPreferences): WebPreferences => {
  const { additionalArguments, ...rest } = preferences;
  return {
    ...rest,
    ...(additionalArguments === undefined ? {} : { additionalArguments: [...additionalArguments] }),
  };
};

/** Makes `BrowserWindow`s. */
const electronWindows = (appIcon: string, taskbar?: TaskbarIdentity): WindowFactory => ({
  create: (options) => {
    const window = new BrowserWindow({
      title: options.title,
      width: options.width,
      height: options.height,
      ...optional('x', options.x),
      ...optional('y', options.y),
      ...optional('show', options.show),
      ...optional('skipTaskbar', options.skipTaskbar),
      ...optional('useContentSize', options.useContentSize),
      ...optional('minWidth', options.minWidth),
      ...optional('minHeight', options.minHeight),
      ...optional('backgroundColor', options.backgroundColor),
      icon: appIcon,
      frame: options.frameless !== true,
      webPreferences: preferencesOf(options.webPreferences),
    });
    // The app's taskbar button relaunches through its exe, so a pin of the running window starts the app as its shortcut does.
    if (taskbar !== undefined) window.setAppDetails({ ...taskbar, appIconPath: appIcon });
    const wrapped = electronWindow(window);
    browserWindows.set(wrapped, window);
    return wrapped;
  },
});

/**
 * `ipcMain.handle`, with the sender frame's URL and `startDrag` on the sender's page; the drag
 * icon is `dragIcon`, the drag badge: `drag-badge@2x.png`, which `createFromPath` reads
 * as a 138 x 88 DIP image at scale factor 2 because of the `@2x` in its name. Electron draws it as a Chromium
 * button (the image, then the first file's path, at most 150 DIP wide, the pointer at the button's centre), so the
 * bubble's square corner is drawn at (69, 44) of the image, where that centre falls; nothing is resized here.
 */
const electronIpc = (dragIcon: string, onSyncError: (error: unknown) => void): IpcPort => {
  const callerOf = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => ({
    senderUrl: event.senderFrame?.url,
    startDrag: (files: readonly string[]) => {
      event.sender.startDrag({
        file: files[0] ?? '',
        files: [...files],
        icon: nativeImage.createFromPath(dragIcon),
      });
    },
  });
  return {
    handle: (channel, handler) => {
      ipcMain.handle(channel, (event, ...args: unknown[]) => handler(callerOf(event), args));
    },
    handleSync: (channel, handler) => {
      ipcMain.on(channel, (event, ...args: unknown[]) => {
        // the renderer waits for this value: whatever fails, it is answered (null)
        event.returnValue = syncAnswer(() => handler(callerOf(event), args), onSyncError);
      });
    },
  };
};

/**
 * The tray icon and a native context menu popped up on demand. The pictures are the 16 px PNGs of `icons`;
 * `createFromPath` loads their `@1.5x` and `@2x` files for the display's scale, so nothing is resized (a resized
 * 192 px icon was blurry at 125 to 200 %).
 */
const electronTray = (icons: TrayIcons): TrayPort => {
  let tray: Tray | undefined;
  const image = (which: TrayImage): NativeImage => nativeImage.createFromPath(icons[which]);
  return {
    create: (tooltip, handlers, which) => {
      tray = new Tray(image(which));
      tray.setToolTip(tooltip);
      tray.on('click', () => {
        handlers.onOpen();
      });
      tray.on('right-click', () => {
        handlers.onContextMenu();
      });
    },
    popUpMenu: (items, onSelect) => {
      const menu = Menu.buildFromTemplate(
        items.map((item) =>
          item.kind === 'separator'
            ? { type: 'separator' as const }
            : {
                label: item.label,
                enabled: item.enabled,
                type: item.checked === undefined ? ('normal' as const) : ('checkbox' as const),
                checked: item.checked ?? false,
                click: () => {
                  onSelect(item.id);
                },
              },
        ),
      );
      tray?.popUpContextMenu(menu);
    },
    setImage: (which) => {
      tray?.setImage(image(which));
    },
    setToolTip: (tooltip) => {
      tray?.setToolTip(tooltip);
    },
    dispose: () => {
      tray?.destroy();
      tray = undefined;
    },
  };
};

/** The system's folder picker, the only native dialog the shell opens. */
const electronDialogs = (): DialogPort => ({
  pickFolder: async (options) => {
    const parent = BrowserWindow.getFocusedWindow();
    const request = {
      title: options.title,
      properties: ['openDirectory' as const],
      ...(options.defaultPath === undefined ? {} : { defaultPath: options.defaultPath }),
    };
    const { filePaths } = await (parent === null
      ? dialog.showOpenDialog(request)
      : dialog.showOpenDialog(parent, request));
    return filePaths;
  },
  pickFile: async (options) => {
    const parent = BrowserWindow.getFocusedWindow();
    const request = {
      title: options.title,
      properties: ['openFile' as const],
      filters: [{ name: options.filter.name, extensions: [...options.filter.extensions] }],
      ...(options.defaultPath === undefined ? {} : { defaultPath: options.defaultPath }),
    };
    const { filePaths } = await (parent === null
      ? dialog.showOpenDialog(request)
      : dialog.showOpenDialog(parent, request));
    return filePaths;
  },
});

/** The displays' bounds in DIP on the virtual screen; Electron's `screen` works only after `ready`. */
export const electronScreen = (): ScreenPort => ({
  displays: () => screen.getAllDisplays().map((display) => ({ ...display.bounds })),
  primaryWorkArea: () => ({ ...screen.getPrimaryDisplay().workArea }),
});

/** The login-item calls of Electron's `app`; `createLoginItem` decides, this only calls. */
export const electronLoginItemOs = (): LoginItemOsPort => ({
  packaged: app.isPackaged,
  readLogin: (args) => {
    const settings = app.getLoginItemSettings({ args: [...args] });
    return {
      openAtLogin: settings.openAtLogin,
      willLaunch: settings.executableWillLaunchAtLogin,
    };
  },
  setOpenAtLogin: (enabled, args) => {
    app.setLoginItemSettings({ openAtLogin: enabled, args: [...args] });
  },
});

/**
 * The taskbar's theme: `nativeTheme.shouldUseDarkColorsForSystemIntegratedUI` (the tray's theme, which is not the apps'),
 * and the system's reduced-motion setting (`systemPreferences.getAnimationSettings()`, the one Chromium's
 * `prefers-reduced-motion` reads on Windows).
 */
const electronTheme = (): ThemePort => ({
  taskbarIsDark: () => nativeTheme.shouldUseDarkColorsForSystemIntegratedUI,
  prefersReducedMotion: () => systemPreferences.getAnimationSettings().prefersReducedMotion,
  appsAreDark: () => nativeTheme.shouldUseDarkColors,
  preferredLanguages: () => app.getPreferredSystemLanguages(),
  onChange: (listener) => {
    nativeTheme.on('updated', listener);
  },
});

/**
 * The ports of the running Electron (`appIcon` for every window, `trayIcons` for the tray, `dragIcon` for the OS drag);
 * `main.ts` adds the ones that are not Electron's (launcher, health, log, API). `extras`: the taskbar identity of the dev exe, and where a failed synchronous bridge call is reported.
 */
export const electronPorts = (
  appIcon: string,
  trayIcons: TrayIcons,
  dragIcon: string,
  extras: { readonly taskbar?: TaskbarIdentity; readonly onSyncError: (error: unknown) => void },
): Pick<ShellPorts, 'app' | 'windows' | 'ipc' | 'tray' | 'theme' | 'dialogs'> => ({
  app: electronApp(),
  windows: electronWindows(appIcon, extras.taskbar),
  ipc: electronIpc(dragIcon, extras.onSyncError),
  tray: electronTray(trayIcons),
  theme: electronTheme(),
  dialogs: electronDialogs(),
});
