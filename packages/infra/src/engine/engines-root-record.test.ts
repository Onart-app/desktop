import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ENGINES_ROOT_RECORD_FILE,
  listSharingConfigs,
  registerSharingConfig,
  unregisterSharingConfig,
} from './engines-root-record.ts';

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'engines-root-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const configIn = (name: string): string => {
  mkdirSync(join(base, name));
  const file = join(base, name, 'config.json');
  writeFileSync(file, '{}');
  return file;
};

describe('the engines’ root record', () => {
  it('lists each config once, in any spelling, and leaves no temp file behind', async () => {
    const root = join(base, 'engines');
    const a = configIn('a');
    await registerSharingConfig(root, a);
    await registerSharingConfig(root, a.toUpperCase());
    await registerSharingConfig(root, configIn('b'));

    expect((await listSharingConfigs(root)).map((file) => file.toLowerCase())).toEqual([
      a.toLowerCase(),
      join(base, 'b', 'config.json').toLowerCase(),
    ]);
    expect(readdirSync(root)).toEqual([ENGINES_ROOT_RECORD_FILE]);
  });

  it('drops a config that is gone, at the next listing and at the next registration', async () => {
    const root = join(base, 'engines');
    const a = configIn('a');
    const b = configIn('b');
    await registerSharingConfig(root, a);
    await registerSharingConfig(root, b);
    rmSync(a);

    expect(await listSharingConfigs(root)).toEqual([b]);
    await registerSharingConfig(root, b);
    expect(JSON.parse(readFileSync(join(root, ENGINES_ROOT_RECORD_FILE), 'utf8'))).toEqual({
      configs: [b],
    });
  });

  it('takes a studio that left out of the record, and deletes the record once it lists nobody', async () => {
    const root = join(base, 'engines');
    const a = configIn('a');
    const b = configIn('b');
    await registerSharingConfig(root, a);
    await registerSharingConfig(root, b);

    await unregisterSharingConfig(root, a.toUpperCase());
    expect(await listSharingConfigs(root)).toEqual([b]);
    await unregisterSharingConfig(root, b);
    expect(readdirSync(root)).toEqual([]);
  });

  it('lists nobody for a root with no record or one that is not ours', async () => {
    const root = join(base, 'engines');
    mkdirSync(root);
    expect(await listSharingConfigs(root)).toEqual([]);
    writeFileSync(join(root, ENGINES_ROOT_RECORD_FILE), 'not json');
    expect(await listSharingConfigs(root)).toEqual([]);
  });
});
