/**
 * The world of the backend watch's tests: a watch over fake ports whose pages go into a fake studio window, with the helpers that
 * kill the server, bring it back and run the polls. Only test files import this file.
 */
import { join } from 'node:path';

import { installQuit } from '../quit.ts';
import { WATCH_MISSES, WATCH_POLL_MS, createServerWatch } from '../server-watch.ts';

import { FAKE_BUILD_ID, fakeShell, healthOf } from './fakes.ts';
import { fakeOwner } from './fakes-owner.ts';
import { settleFully } from './fakes-tray.ts';

import type { ServerWatchDeps } from '../server-watch.ts';

/** The config the watch is made for. */
export const WATCH_CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  buildId: FAKE_BUILD_ID,
};

/** A watch over fake ports with a studio window whose pages the owner shows; `extra` adds what a test varies (a port follow). */
export const watchWorld = (extra: Pick<Partial<ServerWatchDeps>, 'follow' | 'onMoved'> = {}) => {
  const fakes = fakeShell();
  const over = fakeOwner(fakes);
  const { window, owner, confirm } = over;
  const quit = installQuit(fakes.ports, WATCH_CONFIG, true, confirm);
  const clock = fakes.clock;
  const sleeps: number[] = [];
  const sleep = clock.sleep.bind(clock);
  clock.sleep = (ms) => {
    sleeps.push(ms);
    return sleep(ms);
  };
  const recovered: number[] = [];
  const watch = createServerWatch({
    ports: { ...fakes.ports, clock },
    config: WATCH_CONFIG,
    owner,
    quit,
    confirm,
    onRecovered: (port) => recovered.push(port),
    ...extra,
  });
  /** A launcher `up` that really brings the fake server up. */
  const upWorks = (): void => {
    fakes.launcher.onRun = () => {
      fakes.health.answer = healthOf();
    };
  };
  /** The server dies and the watch notices (two missed polls). */
  const crash = async (): Promise<void> => {
    fakes.health.answer = undefined;
    for (let poll = 0; poll < WATCH_MISSES; poll += 1) {
      clock.advance(WATCH_POLL_MS);
      await settleFully();
    }
  };
  const ups = (): number => fakes.launcher.runs.filter((run) => run.command === 'up').length;
  const pages = (): string[] => window.loaded;
  return {
    ...fakes,
    ...over,
    quit,
    watch,
    sleeps,
    recovered,
    upWorks,
    crash,
    ups,
    pages,
    clock,
  };
};
