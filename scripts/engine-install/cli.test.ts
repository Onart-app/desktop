import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  FAKE_PYTHON_FILE,
  makeFakeMachine,
  makeSandbox,
} from '../../packages/infra/src/engine/install/fake-machine.ts';
import { FAKE_PINS, fakeFetch } from '../../packages/infra/src/engine/install/fake-archive.ts';
import { makeDirectActFiles } from '../../packages/infra/src/models/direct-act-files.ts';
import { runCli } from './cli.ts';

import type { Sandbox } from '../../packages/infra/src/engine/install/fake-machine.ts';
import type { CliDeps } from './cli.ts';

const GIB = 1024 ** 3;

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

/** The CLI over the sandbox's repo folder, a fake machine and captured output. */
const cli = (
  overrides: Partial<CliDeps> = {},
): { deps: CliDeps; out: string[]; err: string[]; calls: () => string[] } => {
  const machine = makeFakeMachine();
  const out: string[] = [];
  const err: string[] = [];
  const deps: CliDeps = {
    repoDir: box.repoDir,
    platform: 'win32',
    env: { UV_CACHE_DIR: box.uvCache },
    run: machine.run,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    library: {
      freeSpace: () => 100 * GIB,
      userHome: box.userHome,
      systemDrive: 'C:',
      processAlive: () => false,
      files: makeDirectActFiles({ fetch: fakeFetch() }),
    },
    fetch: fakeFetch(),
    ...overrides,
  };
  return { deps, out, err, calls: () => machine.calls.map((call) => call.key) };
};

describe('engine-install CLI', () => {
  it('prints the same --dry-run plan as the script always did', async () => {
    const { deps, out, err, calls } = cli();
    const home = join(box.repoDir, 'engines', 'comfy');
    const comfy = join(home, 'ComfyUI');
    const python = join(home, '.venv', 'Scripts', 'python.exe');
    const { commit, tag } = FAKE_PINS.comfyui;
    const [pack] = FAKE_PINS.packs;
    const drive = home.slice(0, 2);

    expect(await runCli(['--dry-run'], deps)).toBe(0);

    expect(err).toEqual([]);
    expect(out).toEqual([
      'engine-install --dry-run: nothing is written',
      `  home ${home}`,
      `  uv cache ${box.uvCache} (from UV_CACHE_DIR, hardlink)`,
      '  uv 0.11.23 (fake 2026-06-19)',
      `  ${drive} 100.0 GiB free, needs ~7.7 GiB + 5 GiB margin: ok`,
      `- ComfyUI ${tag} (${commit.slice(0, 8)}) -> ${comfy}`,
      `  would fetch ComfyUI ${commit.slice(0, 8)} (0 MB)`,
      '  requirements check: after the fetch',
      `  would fetch ${pack?.name ?? ''} ${pack?.commit.slice(0, 8) ?? ''} (0 MB)`,
      `- Python 3.12.13 -> ${join(home, 'python')}`,
      `  would fetch ${FAKE_PYTHON_FILE} (0 MB)`,
      `  would run uv python install 3.12.13 --offline --install-dir ${join(home, 'python')} --no-registry --no-bin`,
      `- venv -> ${join(home, '.venv')}`,
      `  would run uv venv ${join(home, '.venv')} --offline --python 3.12.13`,
      `- lock -> ${join(home, 'requirements.lock')}`,
      '  requirements.lock and its file list agree',
      '- packages -> venv (uv pip sync, hashes required)',
      '  would fetch 3 files (0 MB)',
      `  would run uv pip sync requirements.lock --python ${python} --require-hashes --strict ` +
        `--offline --no-index --find-links ${join(home, 'cache', 'tmp', 'wheels')} ` +
        '--build-constraints build-constraints.txt',
      `- model paths -> ${join(home, 'extra_model_paths.yaml')}`,
      '  would write it from model-paths.template.yaml',
      '- check torch + CUDA (one tiny operation on the device)',
      `  would run: ${python} -I -c <import torch; print versions>`,
      `- node list -> ${join(home, 'node-list.json')}`,
      '  would start the engine on the processor and write its node list',
      `- record -> ${join(home, 'install.json')}`,
      '  would write it',
      'dry run done: nothing was changed',
    ]);
    // Only the read-only probes ran: a dry run changes nothing.
    expect(calls()).toEqual(['uv --version', 'uv python list']);
  });

  it('installs and says so, echoing what a change command prints', async () => {
    const { deps, out, err } = cli();
    expect(await runCli([], deps)).toBe(0);
    expect(err).toEqual([]);
    expect(out[0]).toBe('engine-install');
    expect(out.filter((line) => line.includes('Resolved 93 packages'))).toEqual([
      'Resolved 93 packages in 120ms',
    ]);
    expect(out.at(-1)).toBe('engine installed');
  });

  it('prints usage for --help and refuses a non-Windows node', async () => {
    const { deps, out, err } = cli();
    expect(await runCli(['--help'], deps)).toBe(0);
    expect(out).toEqual([
      'node scripts/engine-install.ts [--dry-run] [--home <folder>] | --record-files',
    ]);
    expect(await runCli([], { ...deps, platform: 'linux' })).toBe(1);
    expect(err).toEqual(['engine-install: run it with Windows node']);
  });

  it('--home installs into that folder and takes the tracked files from the repo', async () => {
    const aside = join(box.repoDir, 'engines', 'comfy-aside');
    const { deps, out, err, calls } = cli();
    expect(await runCli(['--dry-run', '--home', aside], deps)).toBe(0);
    expect(err).toEqual([]);
    expect(out).toContain(`  home ${aside}`);
    expect(out).toContain(`- venv -> ${join(aside, '.venv')}`);
    expect(calls()).toEqual(['uv --version', 'uv python list']);
  });

  it('exits 1 with the reason when a guard refuses, before running anything', async () => {
    const { deps, err, calls } = cli();
    // A dry run: a home on C: is refused before any read or write.
    expect(await runCli(['--dry-run'], { ...deps, repoDir: 'C:\\onart-no-such-repo' })).toBe(1);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/^engine-install: engine home C:.*is on C:/);
    expect(calls()).toEqual([]);
  });
});
