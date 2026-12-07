import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { TORCH_BUILD_IDS } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeInstall, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';
import { compileCommand, LOCK_AS_OF, TORCH_BUILDS } from './pins.ts';
import { lockSha256 } from './record.ts';

import type { TorchBuild } from '@onart/contracts';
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
      ...['--require-hashes', '--strict', '--build-constraints', 'build-constraints.txt'],
      ...['--index-url', 'https://download.pytorch.org/whl/cu130'],
      ...['--extra-index-url', 'https://pypi.org/simple', '--index-strategy', 'unsafe-best-match'],
    ]);
    expect(record()).toMatchObject({
      lock: { sha256: await lockSha256(join(box.home, 'requirements.lock')) },
      torch: { build: 'cu130', device: { kind: 'cuda' } },
    });
  });

  const OTHER_BUILDS = TORCH_BUILD_IDS.filter((build) => build !== 'cu130');

  it.each(OTHER_BUILDS)('installs %s from its own lock and index', async (build) => {
    const spec = TORCH_BUILDS[build];
    const { machine, options } = setup({}, { build });
    await installEngine(options);
    const args = syncArgs(machine);
    expect(args.slice(0, 3)).toEqual(['pip', 'sync', spec.lock]);
    expect(args).toEqual(expect.arrayContaining(['--index-url', spec.indexArgs[1]]));
    expect(args).toContain('https://pypi.org/simple');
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
  });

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

  it('compiles the lock of a build with its overrides and index when none came with the resources', async () => {
    const { machine, options } = setup({}, { build: 'cu126' });
    rmSync(join(box.resources, TORCH_BUILDS.cu126.lock));
    await installEngine(options);
    const compile = machine.calls.find((call) => call.key === 'uv pip compile')?.spec.args ?? [];
    expect(compile).toEqual(expect.arrayContaining(['-o', TORCH_BUILDS.cu126.lock]));
    expect(compile).toEqual(expect.arrayContaining(['--override', TORCH_BUILDS.cu126.overrides]));
    expect(compile).toContain('https://download.pytorch.org/whl/cu126');
    expect(compile).toEqual(expect.arrayContaining(['--exclude-newer', LOCK_AS_OF]));
    // no lock before it: the header names the compile as it ran, with no constraint
    expect(compile).not.toContain('--constraint');
    expect(compile).toEqual(
      expect.arrayContaining(['--custom-compile-command', compileCommand('cu126', false)]),
    );
    expect(compileCommand('cu126', false)).not.toContain('--constraint');
  });

  it("compiles a build whose index has no dates under the dated lock's pins, not --exclude-newer", async () => {
    const { machine, options } = setup({}, { build: 'rocm' });
    rmSync(join(box.resources, TORCH_BUILDS.rocm.lock));
    writeFileSync(
      join(box.resources, 'requirements.xpu.lock'),
      'numpy==2.4.1 \\\n    --hash=sha256:aa\ntorch==2.10.0+xpu \\\n    --hash=sha256:bb\nsetuptools==84.0.0 \\\n',
    );
    await installEngine(options);
    const compile = machine.calls.find((call) => call.key === 'uv pip compile')?.spec.args ?? [];
    expect(compile).not.toContain('--exclude-newer');
    expect(compile).toEqual(expect.arrayContaining(['--constraint', 'constraints.txt']));
    expect(compile).toEqual(
      expect.arrayContaining(['--custom-compile-command', compileCommand('rocm')]),
    );
    // the file held only the non-torch pins, and is gone once the compile is over
    expect(readFileSync(join(box.home, TORCH_BUILDS.rocm.lock), 'utf8')).toBe(
      '# compiled by the fake\nnumpy==2.4.1\n',
    );
    expect(existsSync(join(box.home, 'constraints.txt'))).toBe(false);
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
