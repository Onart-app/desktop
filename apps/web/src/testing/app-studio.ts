import type { AppShellBridge, ShellAutostart } from '../shared/lib/index.ts';

/** The shell's side of the bridge as a test drives it: what it answers, and what the page asked. */
export interface FakeShell {
  /** What Windows has: `getAutostart` reads it, `setAutostart` writes it (unless `refuseAutostart`). */
  autostart: ShellAutostart;
  /** The value of every `setAutostart`. */
  writes: boolean[];
  /** A write that Windows does not take: the switch reads back unchanged. */
  refuseAutostart: boolean;
  /** `setAutostart` throws. */
  breakAutostart: boolean;
  /** How many times `getAutostart` was called. */
  reads: () => number;
}

/**
 * Exposes `window.onartShell` with the whole bridge of a shell that has the program's settings (the frame calls do nothing).
 * The page reads it at the moment of use; remove it with `Reflect.deleteProperty(window, 'onartShell')`.
 */
export function installShell(init: Partial<FakeShell> = {}): FakeShell {
  let reads = 0;
  const shell: FakeShell = {
    autostart: { available: true, enabled: false },
    writes: [],
    refuseAutostart: false,
    breakAutostart: false,
    reads: () => reads,
    ...init,
  };
  const bridge: AppShellBridge = {
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: () => Promise.resolve(null),
    getAutostart: () => {
      reads += 1;
      return Promise.resolve({ ...shell.autostart });
    },
    setAutostart: (on) => {
      shell.writes.push(on);
      if (shell.breakAutostart) {
        return Promise.reject(new Error('ipc failed'));
      }
      if (!shell.refuseAutostart && shell.autostart.available) {
        shell.autostart = { ...shell.autostart, enabled: on };
      }
      return Promise.resolve({ ...shell.autostart });
    },
  };
  Reflect.set(window, 'onartShell', bridge);
  return shell;
}
