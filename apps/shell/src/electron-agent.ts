/**
 * The agent API's binding to Electron: {@link AgentPort} and {@link DebuggerPort} over
 * a `BrowserWindow` and its `webContents`, and the {@link AgentHostPort} that starts the server on them.
 * Dev only, like everything of the API: `main.ts` loads this module with a dynamic `import()` behind the
 * dev bundle's `ONART_AGENT` constant, so the release bundle carries none of it. Like `electron-ports.ts`
 * it has no logic: each method is one Electron call, covered by a live run of an agent instance, not by a test. Every decision is made in `agent/`.
 */
import { screen } from 'electron';

import { startAgentServer } from './agent/index.ts';
import { AGENT_ACTIVITY_CHANNEL } from './bridge.ts';
import { browserWindowOf } from './electron-ports.ts';
import { optional } from './optional.ts';

import type { BrowserWindow, WebContents } from 'electron';

import type {
  AgentHostHandle,
  AgentHostInput,
  AgentHostPort,
  AgentPageEvent,
  AgentPort,
  AgentWindowMode,
  AgentWindowState,
  DebuggerPort,
} from './ports.ts';

/** The DevTools protocol version `debugger.attach` asks for. */
const PROTOCOL_VERSION = '1.3';

/** How the window stands: minimized first (Windows still reports a minimized window as visible). */
const modeOf = (window: BrowserWindow): AgentWindowMode => {
  if (window.isMinimized()) return 'minimized';
  return window.isVisible() ? 'visible' : 'hidden';
};

/** The window's state now, with the display it sits on (`screen` works only after `ready`, and the API starts after it). */
const stateOf = (window: BrowserWindow): AgentWindowState => {
  const bounds = window.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const [width = 0, height = 0] = window.getContentSize();
  return {
    mode: modeOf(window),
    focused: window.isFocused(),
    bounds,
    contentSize: { width, height },
    scaleFactor: display.scaleFactor,
    display: { width: display.size.width, height: display.size.height },
  };
};

/** `webContents.capturePage` as PNG bytes; an empty image and a rejection both answer an empty array. */
const captureOf = async (
  contents: WebContents,
  rect: Parameters<AgentPort['capturePage']>[0],
): Promise<Uint8Array> => {
  try {
    const image = await (rect === undefined
      ? contents.capturePage()
      : contents.capturePage({ ...rect }));
    return image.isEmpty() ? new Uint8Array() : image.toPNG();
  } catch {
    return new Uint8Array();
  }
};

/** Tells `handler` about the page's load, navigation, crash and hang events. */
const listenToPage = (contents: WebContents, handler: (event: AgentPageEvent) => void): void => {
  contents.on('did-finish-load', () => {
    handler({ kind: 'load', url: contents.getURL() });
  });
  contents.on('did-navigate', (_event, url) => {
    handler({ kind: 'navigate', url });
  });
  contents.on('did-navigate-in-page', (_event, url) => {
    handler({ kind: 'navigate', url });
  });
  contents.on('render-process-gone', (_event, details) => {
    handler({ kind: 'render-gone', reason: details.reason });
  });
  contents.on('unresponsive', () => {
    handler({ kind: 'unresponsive' });
  });
  contents.on('responsive', () => {
    handler({ kind: 'responsive' });
  });
};

/** The window and its page as the API's {@link AgentPort}; `quit` is the shell's orderly quit. */
const agentPortOf = (window: BrowserWindow, quit: () => void): AgentPort => {
  const { webContents } = window;
  return {
    state: () => stateOf(window),
    showInactive: () => {
      window.showInactive();
    },
    minimize: () => {
      window.minimize();
    },
    moveTo: (x, y) => {
      window.setPosition(x, y);
    },
    displays: () => ({
      all: screen.getAllDisplays().map((display) => ({ ...display.bounds })),
      primary: { ...screen.getPrimaryDisplay().bounds },
    }),
    invalidate: () => {
      webContents.invalidate();
    },
    capturePage: (rect) => captureOf(webContents, rect),
    setContentSize: (width, height) => {
      window.setContentSize(width, height);
    },
    executeJavaScript: (code) => webContents.executeJavaScript(code, true),
    reload: () => {
      webContents.reload();
    },
    onPageEvent: (handler) => {
      listenToPage(webContents, handler);
    },
    notifyActivity: (activity) => {
      if (!webContents.isDestroyed()) webContents.send(AGENT_ACTIVITY_CHANNEL, activity);
    },
    requestQuit: quit,
  };
};

/** `webContents.debugger` as the API's {@link DebuggerPort}: in-process, never a remote debugging port. */
const debuggerPortOf = (contents: WebContents): DebuggerPort => {
  const door = contents.debugger;
  return {
    // A throw inside the executor rejects, as the port says.
    attach: () =>
      new Promise<void>((resolve) => {
        door.attach(PROTOCOL_VERSION);
        resolve();
      }),
    detach: () => {
      door.detach();
    },
    isAttached: () => door.isAttached(),
    send: (method, params) => door.sendCommand(method, params) as Promise<unknown>,
    onEvent: (handler) => {
      door.on('message', (_event, method, params) => {
        handler(method, params);
      });
    },
    onDetach: (handler) => {
      door.on('detach', (_event, reason) => {
        handler(reason);
      });
    },
  };
};

/** Starts the server for the `BrowserWindow` behind `input.window`; the handle is the shell's. */
const startFor = async (input: AgentHostInput): Promise<AgentHostHandle> => {
  const browser = browserWindowOf(input.window);
  if (browser === undefined) throw new Error('the agent API needs a window this shell created');
  const window = agentPortOf(browser, input.quit);
  const server = await startAgentServer({
    identity: {
      tier: input.tier,
      name: input.name,
      slot: input.slot,
      dataDir: input.dataDir,
      build: input.build,
      studioUrl: input.studioUrl,
    },
    port: input.port,
    token: input.token,
    sessionLives: input.sessionLives,
    ...optional('ownerToken', input.ownerToken),
    ...optional('emulate', input.emulate),
    ...optional('log', input.log),
    window,
    debugger: debuggerPortOf(browser.webContents),
    // `POST /eval-main` runs with this: the window port the CLI's `show`/`hide` use, and Electron's own
    // objects for the rest. No token is ever in it.
    evalContext: { window, browserWindow: browser, webContents: browser.webContents },
  });
  return { lastRequestAt: () => server.lastRequestAt(), stop: () => server.stop() };
};

/** The host the dev shell hands `startShell`: starts the agent API on the real window. */
export const electronAgentHost = (): AgentHostPort => ({ start: startFor });
