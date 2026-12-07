import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  chooseFreePort,
  enginePaths,
  isForbiddenPort,
  launchArgs,
  promptVerdict,
  sandboxEnv,
  sandboxLayout,
  sandboxModelPaths,
  writePlaceholders,
} from './node-sandbox.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('ports', () => {
  it('forbids the ports of the reserved ranges and the studio’s own, and no other', () => {
    const rows: [number, boolean][] = [
      [9222, false],
      [9223, true],
      [9232, true],
      [9233, false],
      [9240, true],
      [9241, true],
      [9250, true],
      [9289, true],
      [9290, false],
      [49152, false],
    ];
    for (const [port, forbidden] of rows) {
      expect(isForbiddenPort(port), String(port)).toBe(forbidden);
    }
  });

  it('repicks while the OS hands out a port in a forbidden range', async () => {
    const offered = [9241, 0, 9250, 51234, 51235];
    const port = await chooseFreePort(() => Promise.resolve(offered.shift() ?? 0));
    expect(port).toBe(51234);
  });

  it('gives up after 50 tries', async () => {
    await expect(chooseFreePort(() => Promise.resolve(9241))).rejects.toThrow(/no free port/);
  });
});

describe('the engine command', () => {
  const layout = sandboxLayout('E:\\MyStudio\\.cache\\tmp\\import-template\\sandbox-1');
  const home = join('E:\\MyStudio', 'engines', 'comfy');
  const paths = enginePaths(home);

  it('runs launch.py of the engine home on the CPU with the sandbox data dir, yaml and port', () => {
    expect(launchArgs(paths, layout, 51234)).toEqual([
      join(home, 'launch.py'),
      '--comfy-dir',
      join(home, 'ComfyUI'),
      '--data-dir',
      layout.dataDir,
      '--model-paths',
      layout.modelPaths,
      '--port',
      '51234',
      '--',
      '--cpu',
    ]);
    expect(paths.python).toBe(join(home, '.venv', 'Scripts', 'python.exe'));
  });

  it('lets an installed app start a home on the system drive, which launch.py refuses otherwise', () => {
    expect(launchArgs(paths, layout, 51234, true)).toContain('--allow-system-drive');
    expect(launchArgs(paths, layout, 51234, true).at(-2)).toBe('--');
  });

  it('leaves the card visible when asked to (the install lists the choices this PC offers)', () => {
    const env = sandboxEnv({ PATH: 'p' }, layout, false);
    expect('CUDA_VISIBLE_DEVICES' in env).toBe(false);
    expect(env.HF_HUB_OFFLINE).toBe('1');
  });

  it('hides every CUDA device, forbids Hugging Face network and puts temp inside the sandbox', () => {
    const env = sandboxEnv(
      { PATH: 'p', SystemRoot: 'C:\\Windows', GONE: undefined, CUDA_VISIBLE_DEVICES: '0' },
      layout,
    );
    expect(env).toMatchObject({
      PATH: 'p',
      SystemRoot: 'C:\\Windows',
      CUDA_VISIBLE_DEVICES: '-1',
      HF_HUB_OFFLINE: '1',
      TEMP: layout.tmpDir,
      TMP: layout.tmpDir,
    });
    expect('GONE' in env).toBe(false);
  });

  it("renders the model yaml with infra's renderer: the sandbox models root, checkpoints included", () => {
    const yaml = sandboxModelPaths(layout, 'E:\\MyStudio\\engines\\comfy\\custom_nodes');
    expect(yaml).toContain(`base_path: '${layout.modelsDir}'`);
    expect(yaml).toContain('checkpoints: checkpoints');
    expect(yaml).toContain('custom_nodes');
    expect(yaml).not.toContain('Documents');
  });
});

describe('writePlaceholders', () => {
  it('writes a zero-byte file per path under the model root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sandbox-'));
    dirs.push(root);
    const written = await writePlaceholders(root, [
      'vae/ae.safetensors',
      'vae/owner__repo/ae.safetensors',
    ]);
    expect(written).toEqual([
      join(root, 'vae', 'ae.safetensors'),
      join(root, 'vae', 'owner__repo', 'ae.safetensors'),
    ]);
    expect((await stat(written[1] ?? '')).size).toBe(0);
    expect(await readFile(written[0] ?? '', 'utf8')).toBe('');
  });
});

describe('promptVerdict', () => {
  it('accepts a 200 with no node errors', () => {
    expect(promptVerdict({ status: 200, body: { prompt_id: 'x', node_errors: {} } })).toEqual([]);
  });

  it("lists the engine's own messages for a refused prompt", () => {
    expect(
      promptVerdict({
        status: 400,
        body: {
          error: { message: 'Prompt outputs failed validation', details: '' },
          node_errors: {
            '3': {
              class_type: 'VAELoader',
              errors: [{ message: 'Value not in list', details: "vae_name: 'x'" }],
            },
          },
        },
      }),
    ).toEqual(['Prompt outputs failed validation', "3 VAELoader: Value not in list vae_name: 'x'"]);
  });

  it('names a bare status and a string error', () => {
    expect(promptVerdict({ status: 500, body: null })).toEqual(['the engine answered 500']);
    expect(promptVerdict({ status: 400, body: { error: 'bad' } })).toEqual(['bad']);
  });
});
