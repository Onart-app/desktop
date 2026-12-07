/**
 * The window's guard against screen capture: while the page shows the anonymous session's workspace, the window's content protection
 * is on (a Windows screenshot, a recording or a screen share sees nothing of the window); with any other workspace on screen it is
 * off, so ordinary screenshots work. The page says its state (`setCaptureGuard`, answered synchronously: the page says it at mount and at
 * every change, before the session's frames render); the shell keeps the last state and sets it again after every page load, so a
 * reload never leaves the window open while the page is still starting. Everything goes through ports.
 */
import type { ShellWindow } from './ports.ts';
import type { ShellLog } from './shell-log.ts';

/** The window's capture guard as the bridge reads and sets it. */
export interface CaptureGuard {
  /** Whether the window is protected now. */
  state(): boolean;
  /** Protects the window (`true`) or not; answers whether it is protected after. */
  set(on: boolean): boolean;
}

/** A caller that registers no guard (the bridge's handlers built with none): the page learns it is not protected. */
export const NO_CAPTURE_GUARD: CaptureGuard = { state: () => false, set: () => false };

/** A guard whose window comes later: it answers as {@link NO_CAPTURE_GUARD} until {@link LateCaptureGuard.bind} gives it the real one. */
export interface LateCaptureGuard extends CaptureGuard {
  /** From now on the calls go to `guard`. */
  bind(guard: CaptureGuard): void;
}

/** A guard that can be registered with the bridge before the window it guards exists. */
export const lateCaptureGuard = (): LateCaptureGuard => {
  let bound = NO_CAPTURE_GUARD;
  return {
    state: () => bound.state(),
    set: (on) => bound.set(on),
    bind: (guard) => {
      bound = guard;
    },
  };
};

/** What the guard is made from. */
export interface CaptureGuardDeps {
  readonly window: ShellWindow;
  readonly log: ShellLog;
}

/**
 * Starts the guard of `window`: off until the page says otherwise, and again set to the last said state after every page load.
 * A window that is gone is not protected and nothing is set on it.
 */
export const startCaptureGuard = ({ window, log }: CaptureGuardDeps): CaptureGuard => {
  let protectedNow = false;
  const show = (): void => {
    if (!window.isDestroyed()) window.setContentProtection(protectedNow);
  };
  window.onLoaded(() => {
    if (protectedNow) show();
  });
  return {
    state: () => protectedNow,
    set: (on) => {
      if (window.isDestroyed()) return false;
      const changed = on !== protectedNow;
      protectedNow = on;
      show();
      if (changed) log.info('capture-guard', { on });
      return protectedNow;
    },
  };
};
