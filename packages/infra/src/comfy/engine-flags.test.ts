import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  flagsBeside,
  MANAGED_ENGINE_FLAGS,
  MANAGED_ENGINE_FLAG_PATTERN,
  parseEngineFlagNames,
  readEngineFlagNames,
  refuseEngineFlags,
  usableEngineFlags,
} from './engine-flags.ts';

/** The parser's own forms: a group, flags with no value, one value, a number, a list. */
const SOURCE = [
  'vram_group = parser.add_mutually_exclusive_group()',
  'vram_group.add_argument("--lowvram", action="store_true", help="nargs=\'+\' in its words")',
  'vram_group.add_argument("--cpu", action="store_true", help="b")',
  'parser.add_argument("--reserve-vram", type=float, default=None, help="c")',
  'parser.add_argument("--vram-headroom", type=float, default=0, help="c")',
  'parser.add_argument("--cuda-malloc", action="store_true", help="f")',
  'cache_group = parser.add_mutually_exclusive_group()',
  'cache_group.add_argument("--cache-lru", type=int, default=0, help="d")',
  'cache_group.add_argument("--cache-none", action="store_true", help="e")',
  'parser.add_argument("--cuda-device", type=str, default=None, help="f")',
  'parser.add_argument("--preview-method", type=LatentPreviewMethod, action=EnumAction, help="g")',
  'parser.add_argument("--enable-dynamic-vram", action="store_true", help="h")',
  'parser.add_argument("--listen", type=str, nargs="?", help="i")',
  'parser.add_argument("--fast", nargs="*", type=PerformanceFeature, help="j")',
  'parser.add_argument("--async-offload", nargs=\'?\', const=2, type=int, help="k")',
].join('\n');
const KNOWN = parseEngineFlagNames(SOURCE);

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe('the managed flags', () => {
  it('are the ones launch.py refuses, the same words and the same pattern', () => {
    const launch = readFileSync(
      join(import.meta.dirname, '../../../../engines/comfy/launch.py'),
      'utf8',
    );
    const list = /MANAGED_FLAGS = \(([^)]*)\)/.exec(launch)?.[1] ?? '';
    const words = [...list.matchAll(/"(--[a-z0-9-]+)"/g)].map((found) => found[1]);
    const pattern = /MANAGED_PATTERN = re\.compile\(r"([^"]+)"\)/.exec(launch)?.[1];

    expect(MANAGED_ENGINE_FLAGS).toEqual(words);
    expect(MANAGED_ENGINE_FLAG_PATTERN.source).toBe(`^${pattern ?? ''}$`);
  });
});

describe('refuseEngineFlags', () => {
  it('lets the flags of the engine and their values through, and an empty list too', () => {
    expect(refuseEngineFlags([], KNOWN)).toBeUndefined();
    expect(
      refuseEngineFlags(['--lowvram', '--vram-headroom', '2', '--cache-lru=10'], KNOWN),
    ).toBeUndefined();
  });

  it.each([
    ['--port', 'managed'],
    ['--output-directory=F:\\x', 'managed'],
    ['--enable-dynamic-vram', 'studio'],
    ['--enable-dyn', 'studio'],
    ['-h', 'not-a-flag'],
    ['10', 'not-a-flag'],
    ['--no-such-flag', 'unknown'],
    ['--cuda', 'unknown'],
  ])('refuses %s as %s', (word, reason) => {
    expect(refuseEngineFlags([word], KNOWN)).toEqual({ flag: word, reason });
  });

  it('names the first bad word, takes an abbreviation of one flag, and judges the unknown only when the engine is known', () => {
    expect(refuseEngineFlags(['--cpu', '--vram-head', '2'], KNOWN)).toBeUndefined();
    expect(refuseEngineFlags(['--cpu', '--port', '--nope'], KNOWN)).toMatchObject({
      flag: '--port',
    });
    expect(refuseEngineFlags(['--no-such-flag'], undefined)).toBeUndefined();
    expect(refuseEngineFlags(['--port'], undefined)).toMatchObject({ reason: 'managed' });
  });

  it('refuses what the parser would stop on: two of one exclusive group, or one beside the flag the studio passes', () => {
    expect(refuseEngineFlags(['--lowvram', '--cpu'], KNOWN)).toEqual({
      flag: '--cpu',
      reason: 'conflict',
      with: '--lowvram',
    });
    expect(refuseEngineFlags(['--low', '--cpu', '--cache-none'], KNOWN)).toMatchObject({
      reason: 'conflict',
      with: '--lowvram',
    });
    expect(refuseEngineFlags(['--lowvram'], parseEngineFlagNames(SOURCE, ['--cpu']))).toEqual({
      flag: '--lowvram',
      reason: 'conflict',
      with: '--cpu',
    });
    expect(refuseEngineFlags(['--cpu', '--cpu'], KNOWN)).toBeUndefined();
  });

  it.each([
    [['--cpu', 'foo']],
    [['--cpu=1']],
    [['--vram-headroom']],
    [['--vram-headroom', 'abc']],
    [['--vram-headroom=abc']],
    [['--cache-lru', '1.5']],
  ])('refuses the values %j as the parser would', (words) => {
    expect(refuseEngineFlags(words, KNOWN)).toMatchObject({ flag: words[0], reason: 'bad-value' });
  });

  it('takes the values the parser takes', () => {
    expect(
      refuseEngineFlags(
        ['--vram-headroom=2.5', '--cache-lru', '10', '--cuda-device', '0,1'],
        KNOWN,
      ),
    ).toBeUndefined();
    expect(refuseEngineFlags(['--fast', 'autotune', 'cublas_ops'], KNOWN)).toBeUndefined();
    expect(refuseEngineFlags(['--fast'], KNOWN)).toBeUndefined();
  });
});

describe('usableEngineFlags', () => {
  it('leaves out a flag the engine lost together with its values, so no stray value ends the parser', () => {
    expect(usableEngineFlags(['--lowvram', '--gone', '3', '--vram-headroom', '2'], KNOWN)).toEqual({
      kept: ['--lowvram', '--vram-headroom', '2'],
      dropped: ['--gone'],
    });
  });

  it('leaves out what a stored list would stop the parser on: a value too many, and a flag of a group the studio now takes', () => {
    expect(
      usableEngineFlags(
        ['--lowvram', '--force', 'x', '--cache-none'],
        parseEngineFlagNames(
          `${SOURCE}\nparser.add_argument("--force", action="store_true", help="k")`,
          ['--cpu'],
        ),
      ),
    ).toEqual({ kept: ['--cache-none'], dropped: ['--lowvram', '--force'] });
  });

  it('leaves out a stored flag the memory ceilings now own, with its value', () => {
    expect(usableEngineFlags(['--reserve-vram', '2', '--lowvram'], KNOWN)).toEqual({
      kept: ['--lowvram'],
      dropped: ['--reserve-vram'],
    });
  });
});

describe('flagsBeside', () => {
  it('drops a studio flag with its values when the user’s flags take its exclusive group', () => {
    expect(
      flagsBeside(['--cache-lru', '5', '--reserve-vram', '2'], ['--cache-none'], KNOWN),
    ).toEqual(['--reserve-vram', '2']);
    expect(flagsBeside(['--cache-lru', '5'], ['--lowvram'], KNOWN)).toEqual(['--cache-lru', '5']);
  });
});

describe('readEngineFlagNames', () => {
  const engineWith = (source: string | undefined): string => {
    const dir = mkdtempSync(join(tmpdir(), 'engine-flags-'));
    folders.push(dir);
    if (source !== undefined) {
      mkdirSync(join(dir, 'comfy'));
      writeFileSync(join(dir, 'comfy', 'cli_args.py'), source);
    }
    return dir;
  };

  it('reads the names, also when the name sits on the line after the call', async () => {
    const dir = engineWith(
      [
        'parser.add_argument("--cpu", action="store_true")',
        'group.add_argument("--fp8_e4m3fn-unet", action="store_true")',
        'parser.add_argument(',
        '    "--front-end-root",',
        ')',
      ].join('\n'),
    );

    expect([...((await readEngineFlagNames(dir))?.flags.keys() ?? [])]).toEqual([
      '--cpu',
      '--fp8_e4m3fn-unet',
      '--front-end-root',
    ]);
  });

  it('answers nothing when the file is missing, so nothing is judged unknown', async () => {
    expect(await readEngineFlagNames(engineWith(undefined))).toBeUndefined();
  });
});
