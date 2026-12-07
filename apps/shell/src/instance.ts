/**
 * What makes a shell an app instance: the Chromium switches, the window's size and
 * its place just past the virtual screen, the web preferences with or without the preload, and the
 * ports an instance must not have (no tray, no login item). Pure: the shell passes them to its ports.
 */
import type { InstanceArgs } from './instance-args.ts';
import type { WindowWebPreferences } from './guards.ts';
import type { DisplayBounds, IpcPort, ShellPorts, TrayPort } from './ports.ts';

/**
 * The Chromium features an instance turns off, joined into the one `disable-features` switch it sets:
 * a later switch of the same name replaces an earlier one (amendment 9), so there is exactly one.
 * `CalculateNativeWinOcclusion`: without it Windows marks a covered or off-screen window occluded and
 * Chromium stops painting it, so shots would be stale.
 */
export const DISABLED_FEATURES: readonly string[] = ['CalculateNativeWinOcclusion'];

/** A Chromium switch: a name and, for most, a value. */
export interface ChromiumSwitch {
  readonly name: string;
  readonly value?: string;
}

/**
 * The switches an instance sets before `ready`, one per name. `disable-gpu`: up to nine instances
 * share the 12 GB card with the engine and the LLM, so they paint in software (amendment 3).
 * `force-device-scale-factor`: `--scale`, default 1, so shots measure in CSS pixels.
 */
export const instanceSwitches = (instance: InstanceArgs): readonly ChromiumSwitch[] => [
  { name: 'disable-gpu' },
  { name: 'force-device-scale-factor', value: String(instance.scale) },
  { name: 'disable-features', value: DISABLED_FEATURES.join(',') },
];

/** Where an instance's window goes and how large it is. */
export interface WindowPlan {
  /** Left edge in DIP: the virtual screen's right edge, so the window overlaps no display. */
  readonly x: number;
  /** Top edge in DIP: the top of the display nearest to that spot. */
  readonly y: number;
  /** The window's content width: the requested one, at most the display's. */
  readonly width: number;
  /** The window's content height: the requested one, at most the display's. */
  readonly height: number;
  /** The size to emulate when the request is larger than the display (Windows shrinks a window to its monitor without notice). */
  readonly emulate: { readonly width: number; readonly height: number } | undefined;
}

/** A display when `screen` reports none (never on a real PC): the common 1080p. */
const FALLBACK_DISPLAY: DisplayBounds = { x: 0, y: 0, width: 1920, height: 1080 };

const rightEdge = (display: DisplayBounds): number => display.x + display.width;

/** The display whose right edge is farthest right (the topmost on a tie): the window will sit next to it. */
const nearestToTheRight = (displays: readonly DisplayBounds[]): DisplayBounds =>
  displays.reduce((best, next) => {
    if (rightEdge(next) !== rightEdge(best)) return rightEdge(next) > rightEdge(best) ? next : best;
    return next.y < best.y ? next : best;
  });

/**
 * Places an instance's window just past the virtual screen (the union of `displays`), not at
 * `x = -32000` (that is Windows' own minimized position, amendment 9), and clamps its size to the
 * display it will sit next to; a larger request is emulated instead. Live: on two displays the
 * window stood at x = 4480, past both, and Windows left it there.
 */
export const planWindow = (
  displays: readonly DisplayBounds[],
  size: { readonly width: number; readonly height: number },
): WindowPlan => {
  const known = displays.length === 0 ? [FALLBACK_DISPLAY] : displays;
  const virtualRight = Math.max(...known.map(rightEdge));
  const near = nearestToTheRight(known);
  const width = Math.min(size.width, near.width);
  const height = Math.min(size.height, near.height);
  const fits = width === size.width && height === size.height;
  return {
    x: virtualRight,
    y: near.y,
    width,
    height,
    emulate: fits ? undefined : { width: size.width, height: size.height },
  };
};

/**
 * The web preferences of an instance's window: the shell's hardening, `backgroundThrottling` off so
 * a window nobody looks at keeps painting, and no preload under `--browser` (the page then has no
 * `onartShell` and runs its browser path).
 */
export const instanceWebPreferences = (
  base: WindowWebPreferences,
  browser: boolean,
): WindowWebPreferences => {
  const { preload, ...rest } = base;
  return {
    ...rest,
    ...(browser || preload === undefined ? {} : { preload }),
    backgroundThrottling: false,
  };
};

/** A tray that does nothing: an instance has no tray icon, and the quit machine still calls one. */
export const NO_TRAY: TrayPort = {
  create: () => undefined,
  setImage: () => undefined,
  popUpMenu: () => undefined,
  setToolTip: () => undefined,
  dispose: () => undefined,
};

/**
 * Why an instance starts no OS drag: Electron's `startDrag` runs Windows' modal drag loop, which holds the
 * main process until a real mouse button is released. Synthetic input never releases one, so the instance stopped
 * answering, and the loop would drop the files wherever the user's mouse went next. Agents drag frames in a
 * `--browser` instance, where the page's own drag-and-drop runs.
 */
const NO_OS_DRAG = 'an agent instance starts no OS drag; drag frames in a --browser instance';

/** `ipc` whose callers cannot start an OS drag: `startDrag` throws {@link NO_OS_DRAG}, so the bridge answers `failed`. */
const withoutOsDrag = (ipc: IpcPort): IpcPort => {
  const wrapped =
    (handler: Parameters<IpcPort['handle']>[1]): Parameters<IpcPort['handle']>[1] =>
    (caller, args) =>
      handler(
        {
          senderUrl: caller.senderUrl,
          startDrag: () => {
            throw new Error(NO_OS_DRAG);
          },
        },
        args,
      );
  return {
    handle: (channel, handler) => {
      ipc.handle(channel, wrapped(handler));
    },
    handleSync: (channel, handler) => {
      ipc.handleSync(channel, wrapped(handler));
    },
  };
};

/**
 * `ports` as an instance sees them: no tray, no login item (the bridge then reports autostart as unavailable), no OS
 * drag ({@link NO_OS_DRAG}), and nothing on the user's desktop: an outside link and a reveal are only logged (his Chrome,
 * started from here, would inherit the instance's TEMP and hold it; Explorer would open over his work).
 */
export const instancePorts = (ports: ShellPorts): ShellPorts => ({
  ...ports,
  app: {
    ...ports.app,
    openExternal: (url) => {
      ports.log.info('external-link-ignored', { url });
      return Promise.resolve();
    },
    showItemInFolder: (path) => {
      ports.log.info('reveal-ignored', { path });
    },
  },
  tray: NO_TRAY,
  loginItem: undefined,
  ipc: withoutOsDrag(ports.ipc),
});
