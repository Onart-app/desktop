import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sweepScratch } from './leftovers.ts';

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'leftovers-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('sweeping the places the studio’s own processes write scratch files in', () => {
  it('removes a day-old TEMP file, the compile cache of another version and a crashed reader’s files, once, and nothing else', async () => {
    const places = {
      scratch: { tmp: join(base, 'tmp'), compileCache: join(base, 'cc') },
      readerDir: join(base, 'reader'),
      version: '2.0.0',
      now: Date.now(),
    };
    for (const dir of [places.scratch.tmp, places.scratch.compileCache, places.readerDir]) {
      mkdirSync(dir);
    }
    writeFileSync(join(places.scratch.tmp, 'old.tmp'), 'o');
    writeFileSync(join(places.scratch.tmp, 'new.tmp'), 'n');
    const stale = new Date(places.now - 3 * 86_400_000);
    utimesSync(join(places.scratch.tmp, 'old.tmp'), stale, stale);
    writeFileSync(join(places.scratch.compileCache, 'entry'), 'x');
    writeFileSync(join(places.scratch.compileCache, '.onart-version'), '1.0.0\n');
    writeFileSync(join(places.readerDir, 'a.dll'), 'a');
    utimesSync(join(places.readerDir, 'a.dll'), stale, stale);

    const first = await sweepScratch(places);
    writeFileSync(join(places.scratch.compileCache, 'entry2'), 'y'); // the same version fills it again
    const second = await sweepScratch(places);

    expect(first).toEqual({ tmp: 1, compileCache: 2, reader: 1 });
    expect(second.compileCache).toBe(0);
    expect(readdirSync(places.scratch.tmp)).toEqual(['new.tmp']);
    expect(readdirSync(places.scratch.compileCache).sort()).toEqual(['.onart-version', 'entry2']);
  });
});
