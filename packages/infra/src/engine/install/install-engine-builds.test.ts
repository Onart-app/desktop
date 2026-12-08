import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { TORCH_BUILD_IDS } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeInstall, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';
import { compileCommand, TORCH_BUILDS } from './pins.ts';
import { lockSha256 } from './record.ts';
import { readWheelList, wheelListFile } from './wheel-list.ts';

import type { TorchBuild } from '@onart/contracts';
import type { FakeActFiles } from './fake-act-files.ts';
import type { FakeMachine, FakeMachineOptions, Sandbox } from './fake-machine.ts';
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

const keys = (machine: FakeMachine): string[] => machine.calls.map((call) => call.key);

const record = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(box.home, 'install.json'), 'utf8')) as Record<string, unknown>;

describe('installEngine: the torch build', () => {
  const syncArgs = (machine: FakeMachine): readonly string[] =>
    machine.calls.find((call) => call.key === 'uv pip sync')?.spec.args ?? [];

  const python = (): string => join(box.home, '.venv', 'Scripts', 'python.exe');

  it('installs cu130 with the arguments it always had', async () => {
    const { machine, options } = setup();
    await installEngine(options);
    expect(syncArgs(machine)).toEqual([
      ...['pip', 'sync', 'requirements.lock', '--python', python()],
      ...['--require-hashes', '--strict', '--offline', '--no-index'],
      ...['--find-links', join(box.home, 'cache', 'tmp', 'wheels')],
      ...['--build-constraints', 'build-constraints.txt'],
    ]);
    expect(record()).toMatchObject({
      lock: { sha256: await lockSha256(join(box.home, 'requirements.lock')) },
      torch: { build: 'cu130', device: { kind: 'cuda' } },
    });
  });

  const OTHER_BUILDS = TORCH_BUILD_IDS.filter((build) => build !== 'cu130');

  it.each(OTHER_BUILDS)(
    'installs %s from its own lock and the wheels of its own list',
    async (build) => {
      const spec = TORCH_BUILDS[build];
      const { machine, options } = setup({}, { build });
      await installEngine(options);
      const args = syncArgs(machine);
      expect(args.slice(0, 3)).toEqual(['pip', 'sync', spec.lock]);
      expect(args).not.toContain('--index-url');
      const list = await readWheelList(join(box.resources, wheelListFile(spec.lock)));
      const fetched = (options.files as FakeActFiles).landed;
      expect(fetched).toEqual(expect.arrayContaining(list.files.map((file) => file.file)));
      // the check looks for this build's device and names it in the record
      const script = machine.calls.find((call) => call.key === 'python -I')?.spec.args[2];
      expect(script).toContain(`KIND = "${spec.verify}"`);
      expect(record()).toMatchObject({
        lock: { sha256: await lockSha256(join(box.home, spec.lock)) },
        torch: {
          build,
          device: spec.verify === 'none' ? null : { kind: expect.any(String) as unknown },
        },
      });
    },
  );

  it('syncs again, and records the new build, when a run asks for another build', async () => {
    await installEngine(setup({}, { build: 'cpu' }).options);
    const same = setup({}, { build: 'cpu' });
    await installEngine(same.options);
    expect(keys(same.machine)).not.toContain('uv pip sync');

    const other = setup({}, { build: 'cu130' });
    await installEngine(other.options);
    expect(keys(other.machine)).toContain('uv pip sync');
    expect(record()).toMatchObject({ torch: { build: 'cu130' } });
  });

  it('installs no build whose lock has no file list: nothing is fetched and uv never runs', async () => {
    const { machine, options } = setup({}, { build: 'xpu' });
    rmSync(join(box.resources, wheelListFile(TORCH_BUILDS.xpu.lock)));
    await expect(installEngine(options)).rejects.toThrow(/file list/);
    expect(keys(machine)).not.toContain('uv pip sync');
    expect(
      (options.files as FakeActFiles).landed.filter((name) => name.startsWith('torch')),
    ).toEqual([]);
  });
});

describe('compileCommand', () => {
  const shipped = (build: TorchBuild): string =>
    readFileSync(
      join(import.meta.dirname, '../../../../../engines/comfy', TORCH_BUILDS[build].lock),
      'utf8',
    )
      .split(/\r?\n/)[1]
      ?.replace(/^#\s+/, '') ?? '';

  it.each(TORCH_BUILD_IDS)('is the line the shipped %s lock was made with', (build) => {
    expect(compileCommand(build)).toBe(shipped(build));
  });
});
