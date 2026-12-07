/**
 * The security guards as pure functions plus the one place that wires them
 * to a window: navigation and new windows locked to the studio's origin, external links to the
 * system browser, permissions denied unless listed, IPC senders checked by origin, and the
 * hardened web preferences.
 */
import type { AppPort, ShellWindow } from './ports.ts';

/** The studio's origin for `port`; the shell only ever loads this one page set (127.0.0.1). */
export const studioOrigin = (port: number): string => `http://127.0.0.1:${String(port)}`;

/**
 * The origin or origins a page may come from: the studio's alone, or (the dev shell with `--hmr`, plan
 * 6.1i) the studio's and the Vite dev server's.
 */
export type Origins = string | readonly string[];

/** The origin of `url`; undefined when it is not a URL or has an opaque origin (`data:`, `about:`). */
const originOf = (url: string | undefined): string | undefined => {
  const origin = url !== undefined && URL.canParse(url) ? new URL(url).origin : undefined;
  return origin === 'null' ? undefined : origin;
};

/** Whether `url` lies in one of `origin` exactly (scheme, host and port); an opaque origin never does. */
export const isStudioUrl = (url: string | undefined, origin: Origins): boolean => {
  const found = originOf(url);
  if (found === undefined) return false;
  return (typeof origin === 'string' ? [origin] : origin).some((one) => found === originOf(one));
};

/** Whether `url` is a page of the studio's own host on some port: where a studio that moved its port lives. */
const isStudioHost = (url: string): boolean => {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname, port } = new URL(url);
  return protocol === 'http:' && hostname === '127.0.0.1' && port !== '';
};

/** Whether `url` is an http(s) link: the only kind the system browser is handed. */
export const isWebUrl = (url: string): boolean => {
  return ['http:', 'https:'].includes(URL.canParse(url) ? new URL(url).protocol : '');
};

/** How a window learns that the studio moved its port. */
export interface PortMove {
  /** Tells whether the studio moved (the port it now holds, taken by the shell by the time this resolves). */
  readonly moved: () => Promise<number | undefined>;
  /** Brings the window to the studio on the port the shell now uses. */
  readonly reload?: () => void;
}

/** What to do with a navigation: let it through, stop it, or stop it and hand the link to the system browser. */
export type NavigationVerdict = 'allow' | 'block' | 'external';

/** The verdict for a navigation to `url` while the studio lives at `origin`. */
export const decideNavigation = (url: string, origin: Origins): NavigationVerdict => {
  if (isStudioUrl(url, origin)) return 'allow';
  return isWebUrl(url) ? 'external' : 'block';
};

/** Permissions the studio page may use, and only from the studio's origin (clipboard copy buttons). */
export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set(['clipboard-sanitized-write']);

/** Deny by default: only {@link ALLOWED_PERMISSIONS}, only for the studio's own origin. */
export const decidePermission = (
  permission: string,
  requestingUrl: string,
  origin: Origins,
): boolean => ALLOWED_PERMISSIONS.has(permission) && isStudioUrl(requestingUrl, origin);

/** Whether an IPC message comes from a frame of the studio page. */
export const isTrustedSender = (senderUrl: string | undefined, origin: Origins): boolean =>
  isStudioUrl(senderUrl, origin);

/** The web preferences of every window: isolated, sandboxed, no Node in the page. */
export interface SecureWebPreferences {
  readonly contextIsolation: true;
  readonly sandbox: true;
  readonly nodeIntegration: false;
  readonly webSecurity: true;
  readonly webviewTag: false;
  readonly allowRunningInsecureContent: false;
  /** Absolute path of the CJS preload bundle. */
  readonly preload: string;
}

/**
 * What a window is made with: {@link SecureWebPreferences}, or (an agent instance) the same
 * hardening with a `preload` that may be absent (`--browser`: the page runs its browser path) and
 * `backgroundThrottling` off, so a window nobody looks at keeps painting for the shots.
 * `additionalArguments` carries the preload's agent flag (`AGENT_ARGUMENT`) when the shell runs the API
 * in this window; `electron-ports.ts` copies it into the mutable array Electron wants.
 */
export type WindowWebPreferences = Omit<SecureWebPreferences, 'preload'> & {
  readonly preload?: string;
  readonly backgroundThrottling?: false;
  readonly additionalArguments?: readonly string[];
};

/** The hardened web preferences with `preload` (an absolute path of the CJS preload). */
export const secureWebPreferences = (preload: string): SecureWebPreferences => ({
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false,
  allowRunningInsecureContent: false,
  preload,
});

/**
 * Locks `window` to `origin()` (one origin or a list; read at each navigation: the port can change): a navigation (or redirect, in any frame) outside it is cancelled
 * and an http(s) link goes to the system browser; a new window is never created, an http(s)
 * target goes to the system browser instead (an instance's `app` opens nothing: `instancePorts`).
 * `portMove` (the user's window) tells whether the studio has moved its port: a page of the studio's host on another port is then
 * the studio itself, and the window loads it instead of handing it to the browser. When the move is learnt on a link to some other
 * port, that link still goes to the browser and `reload` brings the window from the dead origin to the studio on the moved port.
 */
export const guardWindow = (
  window: ShellWindow,
  app: AppPort,
  origin: () => Origins,
  portMove?: PortMove,
): void => {
  const moved = portMove?.moved;
  const reload = portMove?.reload;
  const external = (url: string): void => {
    // A refused browser launch is not the page's business.
    void app.openExternal(url).catch(() => undefined);
  };
  /** Whether the studio moved to the port `url` names: the window then goes there. */
  const follow = async (
    url: string,
    asked: () => Promise<number | undefined>,
  ): Promise<boolean> => {
    try {
      if ((await asked()) === undefined) return false;
      if (!isStudioUrl(url, origin())) {
        reload?.();
        return false;
      }
      // A load that fails is the backend watch's case.
      await window.loadURL(url).catch(() => undefined);
      return true;
    } catch {
      // A record that cannot be read now: the page is an ordinary link.
      return false;
    }
  };
  window.onNavigate((url, prevent) => {
    const verdict = decideNavigation(url, origin());
    if (verdict === 'allow') return;
    prevent();
    if (verdict !== 'external') return;
    if (moved === undefined || !isStudioHost(url)) {
      external(url);
      return;
    }
    void follow(url, moved).then((followed) => {
      if (!followed) external(url);
    });
  });
  window.onWindowOpen((url) => {
    if (isWebUrl(url)) external(url);
    return { action: 'deny' };
  });
};

/**
 * The web preferences of a window that shows only the shell's own pages (an early failure): the same hardening as the studio
 * window, and no preload, so its static page has no bridge at all.
 */
export const pageWebPreferences = (): Omit<SecureWebPreferences, 'preload'> => ({
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false,
  allowRunningInsecureContent: false,
});
