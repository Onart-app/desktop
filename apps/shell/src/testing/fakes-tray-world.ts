/**
 * The world of the tray's tests: the tray installed over fake ports, with the owner of a fake studio window (so the pages of a
 * restart or a stop can be read and their buttons pressed) and the quit machine «Вийти» goes through. Only test files import this
 * file.
 */
import { join } from 'node:path';

import { installQuit } from '../quit.ts';
import { installTray } from '../tray.ts';

import { FAKE_BUILD_ID, fakeShell } from './fakes.ts';
import { fakeOwner } from './fakes-owner.ts';
import { fakeLoginItem, settle } from './fakes-tray.ts';

import type { LifecycleConfig } from '../server-lifecycle.ts';
import type { ServerWatch } from '../server-watch.ts';
import type { TrayActionId, TrayMenuItem } from '../tray-menu.ts';

/** The config the tray is made for. */
export const TRAY_CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  buildId: FAKE_BUILD_ID,
};

/** A tray over fake ports, with the quit machine it hands «Вийти» to. */
export const trayWorld = (
  withLoginItem = false,
  options: {
    config?: typeof TRAY_CONFIG & Partial<LifecycleConfig>;
    onPortChange?: (p: number) => void;
    watch?: ServerWatch;
  } = {},
) => {
  const config = options.config ?? TRAY_CONFIG;
  const fakes = fakeShell();
  const loginItem = fakeLoginItem();
  const ports = withLoginItem ? { ...fakes.ports, loginItem } : fakes.ports;
  const over = fakeOwner(fakes);
  const quit = installQuit(ports, config, true, over.confirm);
  let opened = 0;
  // the shell's own port: the tray reads it at each use, and the watch moves it when it brings the backend back elsewhere
  let port = config.port;
  installTray({
    ports,
    config,
    currentPort: () => port,
    onPortChange: (next) => {
      port = next;
      options.onPortChange?.(next);
    },
    ...(options.watch === undefined ? {} : { watch: options.watch }),
    openStudio: () => {
      opened += 1;
    },
    quit,
    owner: over.owner,
    confirm: over.confirm,
  });
  /** Right-click, wait for the menu, pick `id`, and let the action run. */
  const choose = async (id: TrayActionId): Promise<void> => {
    fakes.tray.rightClick();
    await settle();
    fakes.tray.pick(id);
    await settle();
  };
  const lastMenu = (): readonly TrayMenuItem[] => fakes.tray.menus.at(-1) ?? [];
  const ids = (): string[] => lastMenu().map((item) => (item.kind === 'separator' ? '-' : item.id));
  return {
    ...fakes,
    loginItem,
    opened: () => opened,
    /** The watch recovered the backend on another port: the shell's port moves, not the tray's copy. */
    movePort: (next: number): void => {
      port = next;
    },
    choose,
    lastMenu,
    ids,
    owner: over.owner,
    /** The studio window and the user's presses of its pages' buttons. */
    window: over.window,
    press: over.press,
    page: over.lastPage,
  };
};

/** A watch that records what the tray told it. */
export const recordingWatch = (): ServerWatch & { readonly calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    pause: () => {
      calls.push('pause');
    },
    resume: (port) => {
      calls.push(`resume:${String(port)}`);
    },
    dispose: () => undefined,
  };
};
