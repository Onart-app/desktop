import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ThirdPartyListSchema } from '../../packages/contracts/src/third-party.ts';

import { listText, missingFrom } from './list.ts';
import { SHIPPED_APPS } from './npm.ts';
import { LIST_FILE, listIsCurrent, readList, readLocks } from './steps.ts';

const REPO = resolve(import.meta.dirname, '..', '..');
/** What a failure here asks for: the file is generated, never edited by hand. */
const STALE =
  'third-party.json is stale: run `node scripts/build-licenses.ts` (PyPI is asked only for new Python packages)';

describe('the generated third-party.json', () => {
  const list = readList(REPO);

  it('exists in the shape the settings read, in the bytes the generator writes', () => {
    expect(list).toBeDefined();
    expect(ThirdPartyListSchema.safeParse(list).success).toBe(true);
    expect(readFileSync(LIST_FILE(REPO), 'utf8'), STALE).toBe(listText(list ?? { packages: [] }));
  });

  it('is what the dependency trees give now, read without the network', async () => {
    const corepackHome = process.env.COREPACK_HOME ?? join(REPO, '.cache', 'corepack');
    expect(await listIsCurrent(REPO, corepackHome), STALE).toBe(true);
  });

  it('covers every package any of the engine locks pins: a lock change needs a rebuilt list', () => {
    expect(missingFrom(list ?? { packages: [] }, readLocks(REPO)), STALE).toEqual([]);
  });

  it('names every production dependency of the shipped apps', () => {
    const names = new Set(list?.packages.map((entry) => entry.name));
    for (const app of SHIPPED_APPS) {
      const manifest = JSON.parse(
        readFileSync(join(REPO, 'apps', app, 'package.json'), 'utf8'),
      ) as { dependencies?: Record<string, string> };
      const external = Object.entries(manifest.dependencies ?? {})
        .filter(([, range]) => !range.startsWith('workspace:'))
        .map(([name]) => name);
      expect(
        external.filter((name) => !names.has(name)),
        `apps/${app}`,
      ).toEqual([]);
    }
    expect(Object.keys(list ?? {})).toEqual(['packages']);
  });

  it('credits what the installer ships as it is: the agent tools’ logos, uv, the Visual C++ runtime and the ported cut-out model code, each with its licence', () => {
    const bundled = list?.packages.filter((entry) => entry.source === 'bundled');
    expect(bundled?.map((entry) => [entry.name, entry.license])).toEqual([
      ['Lobe Icons (logos Simple Icons lacks: agent tools, the image services’ marks)', 'MIT'],
      [
        'Microsoft Visual C++ runtime (msvcp140, vcruntime140)',
        'Microsoft Visual C++ Redistributable terms',
      ],
      ['nobg (FeyNobg cut-out model code, ported into the engine’s node pack)', 'Apache-2.0'],
      ['Simple Icons (agent tool logos)', 'CC0-1.0'],
      ['uv', 'MIT OR Apache-2.0'],
    ]);
  });
});
