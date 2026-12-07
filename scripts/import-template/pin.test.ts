/**
 * The engine pin: the entries are bound to the engine the studio pins and to the template package the importer pins.
 * An engine bump recaptures the fixture and re-checks every entry; this test fails until it does. Adapters import contracts only.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { COMFY_TEMPLATES_VERSION } from '../../packages/contracts/src/manifest-catalog.ts';
import { readEnginePins } from '../../packages/infra/src/engine/install/engine-pins.ts';
import { loadSharp } from '../../packages/infra/src/files/sharp-resizer.ts';
import { importEntry } from './import-entry.ts';
import { openStore } from './templates.ts';
import { loadFixture, repoLookupOf, seededEntries } from './testing.ts';
import { OLDER_WHEELS, TEMPLATES_VERSION } from './wheels.ts';
import { readSeed } from './write.ts';

import type { UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';

const ADAPTER = join(import.meta.dirname, '..', '..', 'adapters', 'comfy-template');
const json = (path: string): unknown => JSON.parse(readFileSync(join(ADAPTER, path), 'utf8'));

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** An unzipped wheel folder as `fetchWheel` leaves it (the marker makes the store reuse it with no fetch). */
async function unzipped(into: string, key: string, files: Record<string, string | Buffer>) {
  await mkdir(join(into, key), { recursive: true });
  await writeFile(join(into, key, '.unzipped'), 'x');
  for (const [path, bytes] of Object.entries(files)) {
    await mkdir(join(into, key, path, '..'), { recursive: true });
    await writeFile(join(into, key, path), bytes);
  }
}

const sha = (bytes: string | Buffer): string => createHash('sha256').update(bytes).digest('hex');

describe('the pins', () => {
  it('records the ComfyUI version infra installs', async () => {
    const fixture = json('src/fixtures/object-info.json') as { comfyui: string };
    const pins = await readEnginePins(join(import.meta.dirname, '..', '..', 'engines', 'comfy'));
    expect(`v${fixture.comfyui}`).toBe(pins.comfyui.tag);
  });

  it('pins the template package version contracts and the importer both name', () => {
    expect(TEMPLATES_VERSION).toBe(COMFY_TEMPLATES_VERSION);
    const wheels = [COMFY_TEMPLATES_VERSION, ...OLDER_WHEELS.map((wheel) => wheel.version)];
    for (const entry of seededEntries()) {
      expect(wheels).toContain(entry.manifest.catalog?.template?.version);
    }
  });

  it('stamps a re-imported entry with the wheel its template was read from, an older one when only it holds the template', async () => {
    const into = await mkdtemp(join(tmpdir(), 'pin-'));
    dirs.push(into);
    const name = 'image_qwen_image_2_1_t2i';
    const workflow = readFileSync(
      join(import.meta.dirname, 'fixtures', 'templates', `${name}.json`),
    );
    const thumb = await (
      await loadSharp()
    )({
      create: { width: 8, height: 8, channels: 3, background: '#808080' },
    })
      .webp()
      .toBuffer();
    const row = {
      name,
      mediaType: 'image',
      openSource: true,
      description: 'Qwen',
      date: '2026-09-14',
    };
    const pinnedRow = { name: 'flux_schnell', mediaType: 'image', openSource: true };
    await unzipped(into, 'core', {
      'comfyui_workflow_templates_core/manifest.json': JSON.stringify({
        templates: [
          {
            id: name,
            bundle: 'media-image',
            assets: [{ filename: `${name}-1.webp`, sha256: sha(thumb) }],
          },
        ],
      }),
    });
    await unzipped(into, 'json', {
      'comfyui_workflow_templates_json/templates/index.json': JSON.stringify([
        { templates: [pinnedRow] },
      ]),
    });
    await unzipped(into, OLDER_WHEELS[0]?.key ?? '', {
      'comfyui_workflow_templates_json/templates/index.json': JSON.stringify([
        { templates: [row] },
      ]),
      [`comfyui_workflow_templates_json/templates/${name}.json`]: workflow,
    });
    await unzipped(into, 'media-image', { [`${name}-1.webp`]: thumb });
    const wheelDeps = {
      fetch: () => Promise.reject(new Error('no network in this test')),
      run: () => Promise.reject(new Error('no unzip in this test')),
      systemRoot: 'C:\\Windows',
    };
    const store = await openStore(wheelDeps, into, OLDER_WHEELS);
    expect(store.versionOf('flux_schnell')).toBe(TEMPLATES_VERSION);

    const id = 'qwen-image-2.1';
    const repoDir = await mkdtemp(join(tmpdir(), 'pin-repo-'));
    dirs.push(repoDir);
    const folder = join(repoDir, 'adapters', 'comfy-template', 'entries', id);
    await mkdir(folder, { recursive: true });
    await copyFile(join(ADAPTER, 'entries', id, 'review.json'), join(folder, 'review.json'));
    await importEntry(
      {
        repoDir,
        store,
        fixture: loadFixture(),
        lookup: repoLookupOf([JSON.parse(workflow.toString('utf8')) as UiWorkflow], loadFixture()),
        search: () => Promise.resolve([]),
        header: () => Promise.resolve({ 'a.weight': { dtype: 'F16', shape: [2, 2] } }),
        scratch: into,
        out: () => undefined,
      },
      id,
    );
    const { entries } = await readSeed(repoDir);
    expect(entries.map((one) => one.entry.manifest.catalog?.template?.version)).toEqual([
      OLDER_WHEELS[0]?.version,
    ]);
  });
});

describe('the adapter package', () => {
  it('imports only contracts besides its own files (the entry schema lives there)', () => {
    const specifiers = new Set<string>();
    for (const file of readdirSync(join(ADAPTER, 'src'), { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) {
        continue;
      }
      const text = readFileSync(join(ADAPTER, 'src', file), 'utf8');
      for (const match of text.matchAll(/from '([^']+)'/g)) {
        if (!(match[1] ?? '').startsWith('.')) {
          // a sub-path of a package (`@onart/contracts/testing`) is that package
          specifiers.add((match[1] ?? '').split('/').slice(0, 2).join('/'));
        }
      }
    }
    expect([...specifiers].sort()).toEqual(['@onart/contracts']);
  });

  it('declares only contracts and zod as dependencies', () => {
    const manifest = json('package.json') as { dependencies: Record<string, string> };
    expect(Object.keys(manifest.dependencies).sort()).toEqual(['@onart/contracts', 'zod']);
  });
});
