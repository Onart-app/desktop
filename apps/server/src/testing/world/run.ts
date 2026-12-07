/**
 * Starts a whole world: the studio, the scene, the follower of its shell and the control server, and writes
 * `<data dir>/world.json` (what a broker records). `main.ts` is the thin process entry around it; the tests call it
 * in-process with a fake process table.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { makePortProbe } from '@onart/infra';

import { makeFollower } from './follow.ts';
import { startControl } from './control.ts';
import { prepare, sceneHasNoStub, sceneSeed } from './scenes.ts';
import { startWorld } from './world.ts';

import type { ProcessInfo } from '@onart/core';
import type { Control } from './control.ts';
import type { Follower, GoneReason } from './follow.ts';
import type { WorldRunOptions } from './args.ts';
import type { World } from './world.ts';

/** The file in the data dir that names a running world. */
export const WORLD_FILE = 'world.json';

/** What a started world tells its starter (one JSON line on stdout, and `world.json`). */
export interface WorldInfo {
  readonly scene: string;
  /** The studio's URL (127.0.0.1 and the port it got). */
  readonly url: string;
  /** The SPA's URL. */
  readonly app: string;
  /** The control server's URL: a broker records it as `controlUrl`, `down` calls `<control>/control/stop`. */
  readonly control: string;
  /** This process. */
  readonly pid: number;
  /** The studio's port. */
  readonly port: number;
  readonly dataDir: string;
  /** The `TEMP` this process runs with (a broker sets it inside the instance folder). */
  readonly temp: string | null;
  readonly startedAt: string;
}

/** What the world needs from its process. */
export interface RunDeps {
  /** The process table: how the follower looks at the shell (infra's `makeWindowsProcessInfo().describe`). */
  readonly describe: ProcessInfo['describe'];
  /** Called when the world has stopped by itself (`system.shutdown`, `POST /control/stop`, the shell gone). */
  readonly onExit: (reason: GoneReason | 'stopped') => void;
  readonly followIntervalMs?: number;
  readonly followMaxUnknown?: number;
}

/** A running world with everything that belongs to it. */
export interface RunningWorld {
  readonly info: WorldInfo;
  readonly world: World;
  readonly control: Control;
  readonly follower: Follower;
  /** Stops the follower, the control server, the studio and the fake hosts, and removes `world.json`; idempotent. */
  stop(): Promise<void>;
}

/**
 * True while something listens on the control port of a `world.json` left in the data dir. A TCP connection on loopback is
 * accepted by the OS whatever the world is busy with; an HTTP answer under a time limit was not: a
 * world too busy to answer in time was taken for gone, and a second world started on its data dir.
 */
const stillRuns = async (dataDir: string): Promise<boolean> => {
  let control: unknown;
  try {
    control = (JSON.parse(readFileSync(join(dataDir, WORLD_FILE), 'utf8')) as { control?: unknown })
      .control;
  } catch {
    return false;
  }
  if (typeof control !== 'string' || !URL.canParse(control)) {
    return false;
  }
  // infra's TCP probe: a connection to `127.0.0.1:<port>`, bounded, never throws
  return makePortProbe().listening(Number(new URL(control).port));
};

/** Starts the world as `options` say; resolves when the control server answers. */
export const runWorld = async (options: WorldRunOptions, deps: RunDeps): Promise<RunningWorld> => {
  if (await stillRuns(options.dataDir)) {
    throw new Error(`a world already runs on ${options.dataDir}; stop it first`);
  }
  // the starters below call `leave`; it is set to the real `stop` once everything exists
  let leave: (reason: GoneReason | 'stopped') => void = () => undefined;
  const world = await startWorld({
    dataDir: options.dataDir,
    webDist: options.webDist,
    port: options.port,
    ...(options.enginePort === undefined ? {} : { enginePort: options.enginePort }),
    stubStepMs: options.stubStepMs,
    ...(options.stubGrid === undefined ? {} : { stubGrid: options.stubGrid }),
    noStub: sceneHasNoStub(options.scene),
    seed: sceneSeed(options.scene),
    onShutdown: () => {
      leave('stopped');
    },
  });
  try {
    await prepare(world, options.scene);
  } catch (error) {
    // never leave a half-prepared studio (and its fake hosts) running
    await world.stop();
    throw error;
  }
  const follower = makeFollower({
    describe: deps.describe,
    onGone: (reason) => {
      leave(reason);
    },
    ...(options.followGraceSec === undefined ? {} : { graceMs: options.followGraceSec * 1000 }),
    ...(deps.followIntervalMs === undefined ? {} : { intervalMs: deps.followIntervalMs }),
    ...(deps.followMaxUnknown === undefined ? {} : { maxUnknown: deps.followMaxUnknown }),
  });
  const control = await startControl(world, options.scene, {
    stop: () => {
      leave('stopped');
    },
    follow: (target) => {
      follower.follow(target);
    },
    following: () => follower.current(),
  });
  const info: WorldInfo = {
    scene: options.scene,
    url: world.studio.url,
    app: `${world.studio.url}/app/`,
    control: control.url,
    pid: process.pid,
    port: world.studio.port,
    dataDir: world.dataDir,
    temp: process.env.TEMP ?? null,
    startedAt: new Date().toISOString(),
  };
  writeFileSync(join(world.dataDir, WORLD_FILE), JSON.stringify(info));

  let stopping: Promise<void> | undefined;
  const stop = (reason: GoneReason | 'stopped'): Promise<void> => {
    stopping ??= (async () => {
      follower.stop();
      await control.stop();
      await world.stop();
      rmSync(join(world.dataDir, WORLD_FILE), { force: true });
      deps.onExit(reason);
    })();
    return stopping;
  };
  leave = (reason) => {
    void stop(reason);
  };
  return { info, world, control, follower, stop: () => stop('stopped') };
};
