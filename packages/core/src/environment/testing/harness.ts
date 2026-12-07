/**
 * The environment procedures' test harness: the installer as a script the test drives, a fake disk, the event bus and the
 * engine slot's calls, shared by the use case's tests.
 */
import { AppError } from '@onart/contracts';
import { expect } from 'vitest';

import { makeMemoryEventBus } from '../../events/testing/index.ts';
import { makeFixedClock } from '../../system/testing/index.ts';
import { makeManageEnvironment } from '../application/manage-environment.ts';

import type {
  InstalledEnvironment,
  InstallProgress,
  ShippedEnvironment,
} from '../domain/environment-status.ts';
import type { InstallOutcome, InstallRun } from '../application/ports.ts';
import type { EnvironmentStatus } from '@onart/contracts';

export const OLD = 'a'.repeat(64);
export const NEW = 'b'.repeat(64);
const COMMIT = '1'.repeat(40);
export const PINNED = '2'.repeat(40);
export const RECORD: InstalledEnvironment = {
  version: 'v0.40.0',
  commit: COMMIT,
  packs: [],
  lock: OLD,
};

/** One progress event of the installer. */
export const step = (
  id: string,
  index: number,
  state: InstallProgress['state'],
  line?: string,
): InstallProgress => ({
  step: id,
  index,
  total: 3,
  label: `heading of ${id}`,
  state,
  ...(line === undefined ? {} : { line }),
});

/** A promise settled from the outside. */
export const gate = <T = void>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

/** The installer as a script: the test decides what each run emits and when it ends. */
export type Script = (
  run: InstallRun,
  disk: { installed: InstalledEnvironment | undefined },
) => Promise<unknown>;

/** What the app pins: ComfyUI as the record has it, the lock `lock`, `pinned` over both; nothing when there is no lock. */
const shippedOf = (
  lock: string | undefined,
  pinned: Partial<ShippedEnvironment> = {},
): ShippedEnvironment | undefined =>
  lock === undefined
    ? undefined
    : { version: 'v0.40.0', commit: COMMIT, packs: [], lock, ...pinned };

/** The use case over a fake disk, bus and engine slot; `script` is the installer. */
export const harness = (
  script: Script,
  start: {
    installed?: InstalledEnvironment;
    shipped?: string;
    pinned?: Partial<ShippedEnvironment>;
  } = {},
) => {
  const clock = makeFixedClock('2026-10-17T08:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const disk: {
    installed: InstalledEnvironment | undefined;
    shipped: ShippedEnvironment | undefined;
  } = {
    installed: start.installed,
    shipped: shippedOf(start.shipped ?? start.installed?.lock, start.pinned),
  };
  const calls: string[] = [];
  const state = {
    busy: undefined as string | undefined,
    failResume: false,
    failures: [] as unknown[],
  };
  const environment = makeManageEnvironment({
    bus,
    clock,
    readInstalled: () => Promise.resolve(disk.installed),
    shipped: () => Promise.resolve(disk.shipped),
    install: (run) => {
      calls.push('install');
      return script(run, disk).then(
        (outcome) => (outcome as InstallOutcome | undefined) ?? undefined,
      );
    },
    busy: () => state.busy,
    suspend: () => {
      calls.push('suspend');
      return Promise.resolve();
    },
    resume: () => {
      calls.push('resume');
      return state.failResume
        ? Promise.reject(new Error('install.json is unreadable'))
        : Promise.resolve();
    },
    onFailure: (error) => state.failures.push(error),
  });
  const statuses = (): EnvironmentStatus[] =>
    bus.events.flatMap((event) => (event.type === 'environment.status' ? [event.data] : []));
  return { environment, disk, calls, state, clock, statuses };
};

/** The installer's checks passing: the run is accepted. */
export const checks = (run: InstallRun): void => {
  run.onStep(step('preflight', 1, 'running'));
  run.onStep(step('preflight', 1, 'running', 'git version 2.52'));
  run.onStep(step('preflight', 1, 'done'));
};

/** The `AppError` a promise rejects with. */
export const failure = async (promise: Promise<unknown>): Promise<AppError> => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

/** An installer that checks, then runs until its gate opens, then writes the record. */
export const gated =
  (open: Promise<void>): Script =>
  async (run, disk) => {
    checks(run);
    run.onStep(step('checkout', 2, 'running'));
    await open;
    run.onStep(step('record', 3, 'running'));
    disk.installed = RECORD;
  };
