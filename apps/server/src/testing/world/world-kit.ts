/**
 * The hooks and helpers of the tests that start a world in their own process: a scratch folder per test, `USERPROFILE`
 * and `HOME` put back afterwards (a world moves them into its data dir), every started world stopped, and a fake process
 * table the test changes to say whether the followed shell lives.
 */
import { afterEach, beforeEach, vi } from 'vitest';

import { runWorld } from './run.ts';
import { makeScratch } from './scratch.ts';

import type { ProcessFacts } from '@onart/core';
import type { WorldRunOptions } from './args.ts';
import type { GoneReason } from './follow.ts';
import type { RunningWorld } from './run.ts';
import type { Scene } from './scenes.ts';
import type { Scratch } from './scratch.ts';

/** What a test sees of its worlds. */
export interface WorldKit {
  readonly scratch: Scratch;
  /** Why each world left, in order (`onExit`). */
  readonly exits: (GoneReason | 'stopped')[];
  /** What the fake process table answers for the followed shell; `undefined`: no such process. */
  shell: ProcessFacts | undefined;
  /** The run options of a scene in this test's scratch (port 0, an instant stub). */
  options(scene: Scene, over?: Partial<WorldRunOptions>): WorldRunOptions;
  /** Starts a real world in this process (a real studio on a real port, fake engines), over the fake process table. */
  start(scene: Scene, over?: Partial<WorldRunOptions>): Promise<RunningWorld>;
}

/** Registers the hooks (call once per test file) and returns the kit; its fields are fresh in every test. */
export const useWorldKit = (): WorldKit => {
  let running: RunningWorld[] = [];
  let current: Scratch | undefined;
  let exits: (GoneReason | 'stopped')[] = [];
  let shell: ProcessFacts | undefined;
  const scratchOf = (): Scratch => {
    if (current === undefined) {
      throw new Error('the scratch folder exists only inside a test');
    }
    return current;
  };
  const options: WorldKit['options'] = (scene, over = {}) => ({
    scene,
    webDist: scratchOf().webDist,
    dataDir: scratchOf().dataDir,
    port: 0,
    enginePort: undefined,
    stubStepMs: 0,
    followGraceSec: undefined,
    ...over,
  });
  beforeEach(() => {
    vi.stubEnv('USERPROFILE', process.env.USERPROFILE ?? '');
    vi.stubEnv('HOME', process.env.HOME ?? '');
    current = makeScratch();
    exits = [];
    shell = undefined;
    running = [];
  });
  afterEach(async () => {
    await Promise.all(running.map((one) => one.stop()));
    vi.unstubAllEnvs();
    current?.remove();
    current = undefined;
  });
  return {
    get scratch() {
      return scratchOf();
    },
    get exits() {
      return exits;
    },
    get shell() {
      return shell;
    },
    set shell(facts) {
      shell = facts;
    },
    options,
    start: async (scene, over = {}) => {
      const world = await runWorld(options(scene, over), {
        describe: () => Promise.resolve(shell),
        onExit: (reason) => exits.push(reason),
        followIntervalMs: 50,
      });
      running.push(world);
      return world;
    },
  };
};

/** `fetch` the control server and read its JSON answer (the caller narrows `body` to the shape it expects). */
export const ctl = async (
  base: string,
  method: string,
  path: string,
): Promise<{ status: number; body: unknown }> => {
  const response = await fetch(`${base}${path}`, { method });
  return { status: response.status, body: await response.json() };
};
