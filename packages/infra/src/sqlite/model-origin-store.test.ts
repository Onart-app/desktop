import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteModelOrigins } from './model-origin-store.ts';
import { openStudioDatabase } from './open-database.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-12-02T12:00:00.000Z') };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-model-origins-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('the record of downloaded model files', () => {
  it('keeps one row a file: a file that replaces another at its path ends the older row, and a removal ignores the path’s case', () => {
    const database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    const origins = makeSqliteModelOrigins(database.db);
    const row = (digit: string, path: string) => ({ sha256: digit.repeat(64), path, bytes: 5 });

    origins.put(row('a', 'diffusion_models/Пейзаж.safetensors'));
    origins.put(row('b', 'vae/ae.safetensors'));
    origins.put(row('c', 'diffusion_models/Пейзаж.safetensors'));
    expect(origins.all().map((one) => one.sha256[0])).toEqual(['c', 'b']);

    origins.remove('DIFFUSION_MODELS/пейзаж.safetensors');
    expect(origins.all().map((one) => one.path)).toEqual(['vae/ae.safetensors']);
    database.close();
  });
});
