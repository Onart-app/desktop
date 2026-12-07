import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeWindowsRecycler } from './windows-recycler.ts';

import type { ReadTool } from './windows-recycler.ts';

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

/** `mountvol` and `reg query` as Windows answers them for a drive whose bin holds `capacityMb` (no value when undefined). */
const tools =
  (capacityMb: number | undefined, nuke = 0): ReadTool =>
  (tool) =>
    Promise.resolve(
      tool === 'mountvol'
        ? '\\\\?\\Volume{0f3a5b6c-1111-2222-3333-444455556666}\\\r\n'
        : [
            'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\BitBucket\\Volume\\{0f3a5b6c}',
            ...(capacityMb === undefined
              ? []
              : [`    MaxCapacity    REG_DWORD    0x${capacityMb.toString(16)}`]),
            `    NukeOnDelete    REG_DWORD    0x${String(nuke)}`,
          ].join('\r\n'),
    );

let scratch: string;
let file: string;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'recycler-'));
  file = join(scratch, 'his weights.safetensors');
  writeFileSync(file, Buffer.alloc(2 * MIB));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('the Windows recycler', () => {
  it('says whether the drive’s bin can hold a file: a file above its capacity, a bin switched off or one it cannot read is refused', async () => {
    const check = (read: ReadTool, bytes: number) =>
      makeWindowsRecycler({ readTool: read }).check(file, bytes);

    expect(await check(tools(14_224), 2 * GIB)).toBe('ok');
    expect(await check(tools(14_224), 15 * GIB)).toBe('too-big');
    // under the stated capacity yet within the measured unsafe band: refused (12 GiB lies below 90 % of it, 13 GiB above)
    expect(await check(tools(14_224), 12 * GIB)).toBe('ok');
    expect(await check(tools(14_224), 13 * GIB)).toBe('too-big');
    expect(await check(tools(14_224, 1), GIB)).toBe('off');
    expect(await check(tools(undefined), GIB)).toBe('off');
    expect(await check(() => Promise.resolve(''), GIB)).toBe('off');
    expect(await makeWindowsRecycler({ readTool: tools(14_224) }).check(`${file}.gone`, 1)).toBe(
      'off',
    );
  });

  it('measures the file itself: a size known from elsewhere that is smaller than the file never lets it through', async () => {
    // a catalog names the pinned size, while the file he placed under that name is bigger than the bin
    expect(await makeWindowsRecycler({ readTool: tools(1) }).check(file, 1000)).toBe('too-big');
  });

  it('asks the bin of the drive a link leads to, and the policy that turns the bin off for every drive', async () => {
    const asked: string[] = [];
    const perDrive: ReadTool = (tool, args) => {
      if (tool === 'mountvol') {
        asked.push(args[0] ?? '');
        return Promise.resolve(
          args[0]?.startsWith('F') === true
            ? '\\\\?\\Volume{0000000f-0000}\\'
            : '\\\\?\\Volume{0000000e-0000}\\',
        );
      }
      return tools(args[1]?.includes('{0000000f') === true ? 1 : 14_224)(tool, args);
    };
    const linked = makeWindowsRecycler({
      readTool: perDrive,
      realPath: () => Promise.resolve('F:\\Elsewhere\\his weights.safetensors'),
    });

    expect(await linked.check(file, 1000)).toBe('too-big');
    expect(asked.map((one) => one.toUpperCase())).toContain('F:\\');

    const policy: ReadTool = (tool, args) =>
      args[1]?.includes('Policies') === true
        ? Promise.resolve('    NoRecycleFiles    REG_DWORD    0x1')
        : tools(14_224)(tool, args);
    expect(await makeWindowsRecycler({ readTool: policy }).check(file, 1000)).toBe('off');
  });

  it('hands the path to PowerShell in the environment, never in the script, and words what the bin answers', async () => {
    const seen: { script: string; path: string | undefined }[] = [];
    const answering = (answer: string) =>
      makeWindowsRecycler({
        runPowerShell: (script, env) => {
          seen.push({ script, path: env?.ONART_RECYCLE_PATH });
          return Promise.resolve(answer);
        },
      });
    const path = 'E:/Models/Тека з пробілами/ручний (v2) & [fp8].safetensors';

    await answering('ok').recycle(path);
    await expect(answering('FileNotFoundException').recycle(path)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(answering('IOException').recycle(path)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'in-use' },
    });
    await expect(answering('SomethingElse').recycle(path)).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect(seen[0]?.path).toBe(path.replaceAll('/', '\\'));
    // the script is ASCII only: a Cyrillic path never stands in it
    expect(/^[\x20-\x7e\r\n]*$/.test(seen[0]?.script ?? '–')).toBe(true);
  });
});
