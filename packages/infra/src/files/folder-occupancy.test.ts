import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isFolderOccupied } from './folder-occupancy.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-occupied-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('isFolderOccupied', () => {
  it('is true for a folder that holds anything and for a file, false for an empty folder and a missing one', () => {
    mkdirSync(join(dir, 'empty'));
    mkdirSync(join(dir, 'full'));
    writeFileSync(join(dir, 'full', 'a.txt'), 'x');

    expect(isFolderOccupied(join(dir, 'full'))).toBe(true);
    expect(isFolderOccupied(join(dir, 'empty'))).toBe(false);
    expect(isFolderOccupied(join(dir, 'missing'))).toBe(false);
    expect(isFolderOccupied(join(dir, 'full', 'a.txt'))).toBe(true);
    expect(isFolderOccupied(join(dir, 'full', 'a.txt', 'below'))).toBe(false);
  });
});
