/**
 * The window buttons of the frameless window: the page draws
 * minimize / maximize / close in its top bar and asks the main process over three bridge members.
 * Every call is checked for its sender first; the answer never carries more than `{ ok }` or the
 * maximized flag. The window's maximize / unmaximize events are pushed back so the page keeps its icon in step
 * (a double click on the bar, Win+arrows and Aero Snap maximize without the button).
 */
import { BRIDGE_CHANNELS, WINDOW_ACTIONS, WINDOW_STATE_CHANNEL } from './bridge.ts';
import { isTrustedSender } from './guards.ts';

import type { BridgeAnswer, WindowAction, WindowState } from './bridge.ts';
import type { Origins } from './guards.ts';
import type { IpcPort, ShellWindow } from './ports.ts';

/** The SPA's ground (the gallery surface, also the start splash's and the start page's background; a test reads `variables.sass`): the colour behind the page, so a frameless window never flashes white. */
export const WINDOW_BACKGROUND = '#0e0e0e';

/** The same ground under the light theme (the light table's gallery, `level(1)`): a window of a light look shows no dark frame. */
export const WINDOW_BACKGROUND_LIGHT = '#d8d8d8';

const FORBIDDEN: BridgeAnswer = { ok: false, reason: 'forbidden' };
const INVALID: BridgeAnswer = { ok: false, reason: 'invalid' };
const OK: BridgeAnswer = { ok: true };

/** What a refused caller reads as the window's state. */
const NOT_MAXIMIZED: WindowState = { maximized: false };

const isAction = (raw: unknown): raw is WindowAction =>
  WINDOW_ACTIONS.some((action) => action === raw);

/** What each action does to `window`. `close` is the normal close: the user's window hides to the tray, an instance quits. */
const ACTIONS: Record<WindowAction, (window: ShellWindow) => void> = {
  minimize: (window) => {
    window.minimize();
  },
  'toggle-maximize': (window) => {
    if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  },
  close: (window) => {
    window.close();
  },
  // a window hidden to the tray or minimized comes back and takes the focus (an agent's `onart window open`)
  raise: (window) => {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  },
};

/** Runs `raw` on `window`; an action the bridge does not know is `invalid` and touches nothing. */
const act = (window: ShellWindow, raw: unknown): BridgeAnswer => {
  if (!isAction(raw)) return INVALID;
  ACTIONS[raw](window);
  return OK;
};

/**
 * Registers `windowAction` and `getWindowState` for `window` and starts pushing its maximize state
 * on {@link WINDOW_STATE_CHANNEL}. A call from a frame outside `origin()` is answered `forbidden`
 * (not maximized for the state) and does nothing.
 */
export const registerWindowHandlers = (
  ipc: IpcPort,
  window: ShellWindow,
  origin: () => Origins,
): void => {
  ipc.handle(BRIDGE_CHANNELS.windowAction, (caller, [action]) =>
    isTrustedSender(caller.senderUrl, origin()) ? act(window, action) : FORBIDDEN,
  );
  ipc.handle(BRIDGE_CHANNELS.getWindowState, (caller) =>
    isTrustedSender(caller.senderUrl, origin())
      ? ({ maximized: window.isMaximized() } satisfies WindowState)
      : NOT_MAXIMIZED,
  );
  window.onMaximizeChange((maximized) => {
    window.send(WINDOW_STATE_CHANNEL, { maximized } satisfies WindowState);
  });
};
