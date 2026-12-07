import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteLlmOrigins } from './llm-origin-store.ts';
import { openStudioDatabase } from './open-database.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock, LlmOrigin } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-19T12:00:00.000Z') };

const Q6 = 'fdedd781c9ce676ab66b018ca247ff78e8a33c98098a822c1e2d5075e7718f66';
const MMPROJ = 'cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864';

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-llm-origins-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const origin = (sha: string, extra: Partial<LlmOrigin> = {}): LlmOrigin => ({
  sha256: sha.repeat(64),
  repo: 'unsloth/gemma-4-E4B-it-GGUF',
  revision: 'b'.repeat(40),
  path: 'gemma-4-E4B-it-Q4_K_M.gguf',
  role: 'model',
  quant: 'Q4_K_M',
  ...extra,
});

describe('makeSqliteLlmOrigins', () => {
  it('starts with the two files the user placed by hand, the model paired with its projector', () => {
    const store = makeSqliteLlmOrigins(database.db);

    expect(store.all()).toEqual([
      {
        sha256: Q6,
        repo: 'unsloth/Qwen3.5-4B-GGUF',
        revision: 'e87f176479d0855a907a41277aca2f8ee7a09523',
        path: 'Qwen3.5-4B-Q6_K.gguf',
        role: 'model',
        quant: 'Q6_K',
        pairSha256: MMPROJ,
      },
      {
        sha256: MMPROJ,
        repo: 'unsloth/Qwen3.5-4B-GGUF',
        revision: 'e87f176479d0855a907a41277aca2f8ee7a09523',
        path: 'mmproj-F16.gguf',
        role: 'projector',
        quant: '',
      },
    ]);
    expect(store.byHash(Q6)?.pairSha256).toBe(MMPROJ);
    expect(store.byHash('0'.repeat(64))).toBeUndefined();
  });

  it('stores an origin by sha256, replaces it, and keeps it across a reopen', () => {
    const store = makeSqliteLlmOrigins(database.db);
    store.put(origin('a', { pairSha256: 'c'.repeat(64) }));
    store.put(origin('a', { quant: 'Q8_0' }));
    store.put(origin('c', { role: 'projector', quant: '', path: 'mmproj-F16.gguf' }));

    expect(store.byHash('a'.repeat(64))).toEqual(origin('a', { quant: 'Q8_0' }));
    expect(store.all().filter((one) => one.repo === 'unsloth/gemma-4-E4B-it-GGUF')).toHaveLength(2);

    database.close();
    database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    const reopened = makeSqliteLlmOrigins(database.db);
    expect(reopened.byHash('c'.repeat(64))?.role).toBe('projector');
    expect(reopened.all()).toHaveLength(4);
  });

  it('refuses a role the table does not know', () => {
    const store = makeSqliteLlmOrigins(database.db);

    expect(() => {
      store.put({ ...origin('a'), role: 'adapter' as 'model' });
    }).toThrow('Database write failed');
  });
});
