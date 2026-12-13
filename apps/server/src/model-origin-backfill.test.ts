import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { recordEarlierInstalls } from './model-origin-backfill.ts';

import type { HubInstall } from '@onart/contracts';
import type { ModelOrigin, ModelOriginStore } from '@onart/core';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'origin-backfill-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const record: HubInstall = {
  repo: 'acme/finetune',
  revision: 'd'.repeat(40),
  path: 'x.safetensors',
  bytes: 7,
  sha256: 'e'.repeat(64),
  folder: 'checkpoints',
  read: { kind: 'tensors' },
  at: 1,
};

/** The folder the install's file lies in, with `size` bytes written there (none when `size` is absent). */
const place = (size?: number): void => {
  const folder = join(root, 'checkpoints', 'hf', 'acme', 'finetune');
  mkdirSync(folder, { recursive: true });
  if (size !== undefined) writeFileSync(join(folder, 'x.safetensors'), Buffer.alloc(size));
};

const storeOf = (rows: ModelOrigin[]): ModelOriginStore => ({
  all: () => rows,
  put: (row) => {
    rows.push(row);
  },
  remove: () => undefined,
});

const run = (rows: ModelOrigin[], readOnly = false) =>
  recordEarlierInstalls({
    installs: () => [{ id: 'hf-acme-finetune', record }],
    origins: storeOf(rows),
    roots: () => [{ path: root, readOnly }],
  });

describe('recordEarlierInstalls', () => {
  it('records the file an install record names once it stands in the studio’s folder with the recorded size, and only once', async () => {
    place(7);
    const rows: ModelOrigin[] = [];

    expect(await run(rows)).toBe(1);
    expect(await run(rows)).toBe(0);

    expect(rows).toEqual([
      { sha256: record.sha256, path: 'checkpoints/hf/acme/finetune/x.safetensors', bytes: 7 },
    ]);
  });

  it('records nothing for a file that is not there, has another size or lies in a read-only folder', async () => {
    const rows: ModelOrigin[] = [];
    place();
    expect(await run(rows)).toBe(0);
    place(8);
    expect(await run(rows)).toBe(0);
    place(7);
    expect(await run(rows, true)).toBe(0);
    expect(rows).toEqual([]);
  });
});
