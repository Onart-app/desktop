import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteLoraTriggers } from './lora-trigger-store.ts';
import { openStudioDatabase } from './open-database.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-lora-triggers-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeSqliteLoraTriggers', () => {
  it('stores, replaces and clears the words of a LoRA, and keeps them across a reopen', () => {
    const store = makeSqliteLoraTriggers(database.db, clock);
    expect(store.all().size).toBe(0);

    store.set('style\\ink.safetensors', ['ink', 'wash']);
    store.set('other.safetensors', ['x']);
    store.set('STYLE\\INK.safetensors', ['ink2']);
    store.clear('other.safetensors');

    expect(store.all()).toEqual(new Map([['style\\ink.safetensors', ['ink2']]]));
    database.close();
    database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    expect(makeSqliteLoraTriggers(database.db, clock).all().get('style\\ink.safetensors')).toEqual([
      'ink2',
    ]);
  });
});
