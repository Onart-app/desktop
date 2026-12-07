/**
 * Rewrites the shipped catalog (`adapters/comfy-template/seed/catalog.json`) from the last built one. Windows, on the repo's Node 26:
 *
 *   node scripts/write-seed.ts --from <data>/catalog/templates
 *
 * `--from` is a store folder of the studio (read only): its newest version of every id joins the seed, and replaces the seed's entry of
 * the same id and graph hash. An entry already in the seed never leaves it, so the graph, hash and variant ids a frame or an installed
 * model is bound to stay. A new entry's thumbnail comes from the templates' CDN, shrunk like the importer's; one the CDN has none of
 * ships without. Exit codes: 0 done, 1 failed, 2 usage, 10 not Node 26.
 */
import './node-guard.ts';

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { currentEntries } from '../packages/core/src/template-catalog/index.ts';
import { makeEntryStore } from '../packages/infra/src/template-catalog/entry-store.ts';
import { fetchTemplateThumb } from '../packages/infra/src/template-catalog/template-thumb.ts';
import { makeThumb } from './import-template/thumb.ts';
import { readSeed, writeSeed } from './import-template/write.ts';

import type { SeedEntry, ThumbFile } from './import-template/write.ts';

const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({ options: { from: { type: 'string' } } });
if (values.from === undefined) {
  console.error('usage: node scripts/write-seed.ts --from <data>/catalog/templates');
  process.exit(2);
}

const keyOf = (one: SeedEntry): string => `${one.entry.manifest.id}/${one.entry.graphSha256}`;
const scratch = join(repoDir, '.cache', 'tmp', 'write-seed');

/** The shrunk thumbnail of a template, or `undefined` when the CDN has none. */
async function thumbOf(template: string): Promise<ThumbFile | undefined> {
  const bytes = await fetchTemplateThumb(fetch, template);
  if (bytes === undefined) {
    return undefined;
  }
  await mkdir(scratch, { recursive: true });
  const source = join(scratch, `${template}.webp`);
  await writeFile(source, bytes);
  return makeThumb(source, scratch);
}

try {
  const seeded = (await readSeed(repoDir)).entries;
  const thumbs = new Map(seeded.map((one) => [one.entry.manifest.id, one.thumb]));
  const stored = await makeEntryStore({ dir: resolve(values.from) }).read();
  const fresh = new Map(
    [...currentEntries(stored.entries).values()].map((entry) => [keyOf({ entry }), entry]),
  );
  const kept = seeded.map((one) => ({ ...one, entry: fresh.get(keyOf(one)) ?? one.entry }));
  const have = new Set(kept.map(keyOf));
  const added: SeedEntry[] = [];
  for (const [key, entry] of fresh) {
    if (!have.has(key)) {
      const template = entry.manifest.catalog?.template?.name;
      const thumb =
        thumbs.get(entry.manifest.id) ??
        (template === undefined ? undefined : await thumbOf(template));
      added.push({ entry, ...(thumb === undefined ? {} : { thumb }) });
    }
  }
  await writeSeed(repoDir, [...kept, ...added]);
  console.log(`seed: ${String(kept.length)} kept, ${String(added.length)} added`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
