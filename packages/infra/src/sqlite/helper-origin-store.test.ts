import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HelperKindSchema } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteHelperOrigins } from './helper-origin-store.ts';
import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';

import type { Clock, HelperOrigin } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-12-02T12:00:00.000Z') };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-helper-origins-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `033` copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '033') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

const originOf = (digit: number, kind: HelperOrigin['kind']): HelperOrigin => ({
  sha256: String(digit).repeat(64),
  kind,
  folder: kind === 'upscaler' ? 'diffusion_models' : 'background_removal',
  file: `${kind}-${String(digit)}.pth`,
  bytes: 1000 + digit,
  source: 'openmodeldb',
  url: `https://example.test/${kind}.pth`,
});

describe('migration 033-helper-origins-folder', () => {
  it('gives the origins an older database holds the folder of their kind and stores the origin of a file of every helper kind with its own', () => {
    const file = join(dir, 'studio.db');
    const kept = { ...originOf(1, 'cutout'), folder: 'background_removal' };
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    older.db
      .prepare(
        'INSERT INTO helper_origins (sha256, kind, file, bytes, source, url) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(kept.sha256, kept.kind, kept.file, kept.bytes, kept.source, kept.url);
    older.close();

    const upgraded = openStudioDatabase({ file, clock });
    const origins = makeSqliteHelperOrigins(upgraded.db);
    HelperKindSchema.options.forEach((kind, at) => {
      origins.put(originOf(at + 2, kind));
    });

    expect(upgraded.applied).toEqual(shippedFrom('033-helper-origins-folder'));
    expect(origins.all().find((one) => one.sha256 === kept.sha256)).toEqual(kept);
    expect(new Set(origins.all().map((one) => one.kind))).toEqual(
      new Set(HelperKindSchema.options),
    );
    upgraded.close();
  });
});
