import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFakeActFiles } from './fake-act-files.ts';
import { fakeInstall, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';

import type { FakeActFiles } from './fake-act-files.ts';
import type { FakeMachineOptions, Sandbox } from './fake-machine.ts';
import type { InstallOptions } from './types.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

const setup = (machineOptions: FakeMachineOptions = {}, overrides: Partial<InstallOptions> = {}) =>
  fakeInstall(box, machineOptions, overrides);

const failure = async (promise: Promise<unknown>): Promise<AppError> => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

const NUMPY = 'numpy-2.4.1-cp312-cp312-win_amd64.whl';
const LAST = 'setuptools-80.10.2-py3-none-any.whl';

describe('the engine install and its Python and packages', () => {
  it('fetches the Python archive and every wheel of the build through the file source before uv runs', async () => {
    const { machine, options } = setup();
    const files = options.files as FakeActFiles;
    await installEngine(options);
    const requestOf = (what: string) =>
      files.requests.find((request) => request.files.some((file) => file.label.what === what));
    const python = requestOf('python');
    const packages = requestOf('packages');
    expect(python?.files).toHaveLength(1);
    expect(python?.folder).toBe(join(box.home, 'cache', 'tmp', 'python-mirror', '20260101'));
    expect(packages?.files.map((file) => [file.owner, file.label])).toEqual(
      Array.from({ length: 3 }, () => ['packages-cu130', { what: 'packages', build: 'cu130' }]),
    );
    expect(machine.calls.map((call) => call.key)).toContain('uv python install');
    // what was fetched for uv is gone once the install is whole
    expect(existsSync(join(box.home, 'cache', 'tmp', 'wheels'))).toBe(false);
    expect(existsSync(join(box.home, 'cache', 'tmp', 'python-mirror'))).toBe(false);
  });

  it('refuses a lock its file list does not serve, before anything is fetched', async () => {
    const { machine, options } = setup();
    const lock = join(box.resources, 'requirements.lock');
    writeFileSync(
      lock,
      `${readFileSync(lock, 'utf8')}extra==1.0 \\\n    --hash=sha256:${'a'.repeat(64)}\n`,
    );
    const error = await failure(installEngine(options));
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toContain('extra');
    expect(machine.calls.map((call) => call.key)).not.toContain('uv pip sync');
    expect((options.files as FakeActFiles).landed).toEqual([]);
  });

  it('refuses a uv that would look for another release of the pinned Python than the archive it was given', async () => {
    const { options } = setup();
    const pin = join(box.resources, 'python-archive.json');
    const moved = readFileSync(pin, 'utf8').replace('"release":"20260101"', '"release":"20260202"');
    writeFileSync(pin, moved);
    const error = await failure(installEngine(options));
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.message).toContain('20260202');
  });
});

describe('a stopped install and its files', () => {
  it('fetches only the files still missing when started again', async () => {
    const stopped = setup({}, { files: makeFakeActFiles({ stopAt: LAST }) });
    const error = await failure(installEngine(stopped.options));
    expect(error.code).toBe('CANCELLED');
    const first = (stopped.options.files as FakeActFiles).landed;
    expect(first).toContain(NUMPY);
    expect(first).not.toContain(LAST);
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);

    const again = setup();
    await installEngine(again.options);
    expect((again.options.files as FakeActFiles).landed).toEqual([LAST]);
    expect(existsSync(join(box.home, 'install.json'))).toBe(true);
  });

  it('ends as a failure of the packages step, with uv never started, when one file does not come', async () => {
    const failed = setup({}, { files: makeFakeActFiles({ failOn: NUMPY }) });
    const error = await failure(installEngine(failed.options));
    expect(error.code).toBe('ENGINE_SUPPLY');
    expect(failed.machine.calls.map((call) => call.key)).not.toContain('uv pip sync');
    expect(failed.events.at(-1)).toMatchObject({ step: 'packages', state: 'failed' });
  });
});
