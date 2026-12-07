import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CARD_README_MAX } from '@onart/core';

import { makeSqliteLoraOrigins } from './lora-origin-store.ts';
import { openStudioDatabase } from './open-database.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock, LoraOrigin } from '@onart/core';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const clock: Clock = { now: () => new Date('2026-10-18T12:00:00.000Z') };

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-lora-origins-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const origin = (sha: string, extra: Partial<LoraOrigin> = {}): Mutable<LoraOrigin> => ({
  sha256: sha.repeat(64),
  repo: 'alice/ink',
  revision: 'b'.repeat(40),
  path: 'ink.safetensors',
  label: 'ink',
  triggerWords: ['inkwash', 'wet ink'],
  triggerSource: 'card',
  license: 'apache-2.0',
  nsfw: false,
  kind: 'image',
  downloadedAt: 1_760_000_000_000,
  ...extra,
});

describe('makeSqliteLoraOrigins', () => {
  it('stores an origin by sha256, replaces it, lists all, and keeps them across a reopen', () => {
    const store = makeSqliteLoraOrigins(database.db);
    expect(store.all()).toEqual([]);
    expect(store.get('a'.repeat(64))).toBeUndefined();

    store.put(origin('a'));
    store.put(origin('c', { label: 'other', downloadedAt: 1_760_000_000_001 }));
    store.put(
      origin('a', {
        label: 'renamed',
        triggerWords: [],
        triggerSource: null,
        nsfw: true,
        kind: 'edit',
      }),
    );

    expect(store.get('a'.repeat(64))).toEqual(
      origin('a', {
        label: 'renamed',
        triggerWords: [],
        triggerSource: null,
        nsfw: true,
        kind: 'edit',
      }),
    );
    expect(store.all().map((item) => item.label)).toEqual(['renamed', 'other']);
    database.close();
    database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    expect(makeSqliteLoraOrigins(database.db).get('c'.repeat(64))?.label).toBe('other');
  });

  it('leaves the licence out when there is none', () => {
    const store = makeSqliteLoraOrigins(database.db);
    const plain = origin('d');
    delete plain.license;

    store.put(plain);

    expect(store.get('d'.repeat(64))).toEqual(plain);
  });

  it('refuses a kind the table does not know', () => {
    const store = makeSqliteLoraOrigins(database.db);

    expect(() => {
      store.put(origin('e', { kind: 'video' as 'image' }));
    }).toThrow(/CHECK constraint failed/);
  });

  it('keeps the card beside the origin without loading it into get or all', () => {
    const store = makeSqliteLoraOrigins(database.db);
    const card = {
      readme: 'Use the trigger inkwash.',
      examples: ['inkwash, a fox', 'inkwash, a pier'],
    };

    store.put(origin('a', { card }));
    store.put(origin('c'));

    expect(store.card('a'.repeat(64))).toEqual(card);
    expect(store.get('a'.repeat(64))).toEqual(origin('a'));
    expect(store.all().every((item) => item.card === undefined)).toBe(true);
    expect(store.card('c'.repeat(64))).toBeUndefined();
    expect(store.card('d'.repeat(64))).toBeUndefined();
  });

  it('cuts a long README, and a put without a card clears the old one', () => {
    const store = makeSqliteLoraOrigins(database.db);
    store.put(origin('a', { card: { readme: 'x'.repeat(CARD_README_MAX + 500), examples: [] } }));

    expect(store.card('a'.repeat(64))?.readme).toHaveLength(CARD_README_MAX);

    store.put(origin('a'));

    expect(store.card('a'.repeat(64))).toBeUndefined();
  });

  it('opens a database made before the card columns: old rows have no card', () => {
    const store = makeSqliteLoraOrigins(database.db);
    database.db
      .prepare(
        `INSERT INTO lora_origins (sha256, repo, revision, path, label, trigger_words, nsfw, kind, downloaded_at)
         VALUES (?, 'alice/ink', ?, 'ink.safetensors', 'ink', '[]', 0, 'image', 1)`,
      )
      .run('f'.repeat(64), 'b'.repeat(40));

    expect(store.get('f'.repeat(64))?.label).toBe('ink');
    expect(store.card('f'.repeat(64))).toBeUndefined();
  });
});
