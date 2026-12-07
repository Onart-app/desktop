import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeLlamaBuildReader, parseLlamaBuild } from './llama-build.ts';

let dir: string;
let exe: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'llama-build-'));
  exe = join(dir, 'llama-server.exe');
  writeFileSync(exe, 'one');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the running llama-server build', () => {
  it('reads the number from what --version prints, in the new and the old wording', () => {
    expect(
      parseLlamaBuild('version: 0.6.0-dev (build 11620, commit 21a19cd3b)\nbuilt with Clang'),
    ).toBe(11620);
    expect(parseLlamaBuild('version: 4521 (abc1234)')).toBe(4521);
    expect(parseLlamaBuild('no version here')).toBeUndefined();
  });

  it('asks once per file and again when the engine is replaced, and says nothing for an exe that will not print', async () => {
    const asked: string[] = [];
    const read = makeLlamaBuildReader({
      exe,
      run: (path) => {
        asked.push(path);
        return Promise.resolve(
          `version: 0.6.0-dev (build ${asked.length > 1 ? '12211' : '11620'}, commit x)`,
        );
      },
    });

    expect(await read()).toBe(11620);
    expect(await read()).toBe(11620);
    expect(asked).toHaveLength(1);

    writeFileSync(exe, 'a newer engine');
    utimesSync(exe, new Date(), new Date(Date.now() + 5000));
    expect(await read()).toBe(12211);

    const broken = makeLlamaBuildReader({ exe, run: () => Promise.reject(new Error('crashed')) });
    expect(await broken()).toBeUndefined();
    expect(await makeLlamaBuildReader({ exe: join(dir, 'gone.exe') })()).toBeUndefined();
  });
});
