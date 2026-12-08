import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { AppError, preflightProblemsOf } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFakeMachine, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';

import type { FakeMachineOptions, Sandbox } from './fake-machine.ts';
import type { InstallOptions } from './types.ts';

const GIB = 1024 ** 3;

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

/** The error of an install refused by the checks. */
async function refused(
  machineOptions: FakeMachineOptions = {},
  overrides: Partial<InstallOptions> = {},
): Promise<AppError> {
  const machine = makeFakeMachine(machineOptions);
  const error = await installEngine({
    home: box.home,
    resources: box.resources,
    uvCacheDir: box.uvCache,
    userHome: box.userHome,
    run: machine.run,
    freeSpace: () => 500 * GIB,
    processAlive: () => false,
    env: { Path: 'C:\\Windows' },
    ...overrides,
  }).then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe('the checks refuse with typed problems', () => {
  it('names an old uv with the minimum', async () => {
    const error = await refused({ uvBanner: 'uv 0.9.4' });
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.details).toEqual({
      problems: [{ kind: 'tool-old', tool: 'uv', minimum: '0.11.0' }],
    });
  });

  it('names the drive that is short and the gigabytes it needs', async () => {
    const error = await refused({}, { freeSpace: () => 2 * GIB });
    const [problem] = preflightProblemsOf(error.details);
    expect(problem?.kind).toBe('space');
    if (problem?.kind === 'space') {
      expect(problem.drive).toMatch(/^[A-Z]:$/);
      expect(problem.needGb).toBeGreaterThan(2);
    }
  });

  it('names missing engine files of the app', async () => {
    const error = await refused({}, { resources: join(box.root, 'nowhere') });
    expect(preflightProblemsOf(error.details)[0]).toEqual({ kind: 'resources' });
  });

  it('names a refused place', async () => {
    const error = await refused({}, { home: 'C:\\onart-test-engine' });
    expect(error.details).toEqual({ problems: [{ kind: 'place' }] });
  });

  it('names an engine folder too long for the deepest path the install writes, with the most it may have, before the engine is built', async () => {
    const home = join(box.home, 'f'.repeat(200));
    const error = await refused({}, { home });
    const [problem] = preflightProblemsOf(error.details);
    expect(problem).toMatchObject({ kind: 'long', path: home });
    expect(problem?.kind === 'long' ? problem.max : 0).toBeLessThan(home.length);
    expect(existsSync(join(home, '.venv'))).toBe(false);
  });

  it('keeps the English prose in the message for the logs', async () => {
    const error = await refused({ uvBanner: null });
    expect(error.message).toContain('uv is not on PATH');
  });
});
