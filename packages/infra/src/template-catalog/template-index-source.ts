import { readdir, readFile, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';
import { downloadWheel, pypiWheel, sha256Hex } from './pypi.ts';
import { openZip } from './zip-reader.ts';

import type { IndexEntry, TemplateIndex, TemplateIndexSource, UiWorkflow } from '@onart/core';

/** The PyPI package that carries the templates index and the workflow files. */
export const TEMPLATES_PACKAGE = 'comfyui-workflow-templates-json';

/** The wheels kept on disk: the one read last and the one before it; the rest go. */
const KEPT_WHEELS = 2;

/** A cached wheel's name: the version and the sha256 it was checked against, so a later read can verify it offline. */
const cachedName = (version: string, sha256: string): string => `${version}-${sha256}.whl`;
const CACHED = /^(.+)-([0-9a-f]{64})\.whl$/;

/** A value the index spells otherwise than the catalog reads it counts as absent: the template is still built, or shown with its reason. */
const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

/** A row of the index as the catalog reads it; a row without a name is no template. */
const IndexRowSchema = z.looseObject({
  name: z.string().min(1),
  title: optional(z.string()),
  description: optional(z.string()),
  tags: optional(z.array(z.string())),
  models: optional(z.array(z.string())),
  date: optional(z.string()),
  openSource: optional(z.boolean()),
  mediaType: optional(z.string()),
  usage: optional(z.number()),
});

/** The templates index of a wheel's bytes. @throws {AppError} `INTERNAL` when the wheel has no templates index. */
function indexOf(version: string, bytes: Uint8Array): TemplateIndex {
  const zip = openZip(bytes);
  const indexName = zip.names.find((name) => name.endsWith('/templates/index.json'));
  const raw = indexName === undefined ? undefined : zip.read(indexName);
  if (indexName === undefined || raw === undefined) {
    throw new AppError('INTERNAL', 'The templates wheel has no templates index', {
      details: { reason: 'format' },
    });
  }
  const folder = indexName.slice(0, indexName.length - 'index.json'.length);
  const categories = JSON.parse(new TextDecoder().decode(raw)) as { templates?: unknown[] }[];
  const byName = new Map<string, IndexEntry>();
  for (const one of categories.flatMap((category) => category.templates ?? [])) {
    const row = IndexRowSchema.safeParse(one);
    if (row.success && !byName.has(row.data.name)) {
      byName.set(row.data.name, row.data as IndexEntry);
    }
  }
  const parsed = new Map<string, { ui: UiWorkflow; sha256: string } | undefined>();
  return {
    version,
    entries: [...byName.values()],
    workflow(name) {
      if (!parsed.has(name)) {
        const file = zip.read(`${folder}${name}.json`);
        parsed.set(name, file === undefined ? undefined : workflowOf(file));
      }
      return parsed.get(name);
    },
  };
}

/** A workflow file's parsed content and the sha256 of its bytes; `undefined` for a file that is not JSON (that template is then not built). */
function workflowOf(file: Uint8Array): { ui: UiWorkflow; sha256: string } | undefined {
  try {
    return {
      ui: JSON.parse(new TextDecoder().decode(file)) as UiWorkflow,
      sha256: sha256Hex(file),
    };
  } catch {
    return undefined;
  }
}

/** The cached wheels, newest first, each with the bytes its name's sha256 vouches for (a file that does not match is not offered). */
async function cachedWheels(
  dir: string,
): Promise<{ file: string; version: string; bytes: Uint8Array }[]> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((name) =>
    CACHED.test(name),
  );
  const dated = await Promise.all(
    names.map(async (name) => ({ name, at: (await stat(join(dir, name))).mtimeMs })),
  );
  const found: { file: string; version: string; bytes: Uint8Array }[] = [];
  for (const { name } of dated.toSorted((a, b) => b.at - a.at)) {
    const [, version, sha256] = CACHED.exec(name) ?? [];
    const bytes = await readFile(join(dir, name)).catch(() => undefined);
    if (version !== undefined && bytes !== undefined && sha256Hex(bytes) === sha256) {
      found.push({ file: name, version, bytes });
    }
  }
  return found;
}

/** Deletes our cached wheels beyond the bound, oldest first, sparing `spared`, and any whose sha256 no longer matches its name. */
async function trimWheels(dir: string, spared: string): Promise<void> {
  const kept = await cachedWheels(dir);
  const sound = new Set(kept.map((one) => one.file));
  const names = await readdir(dir).catch(() => [] as string[]);
  const beyond = kept.filter((one) => one.file !== spared).slice(KEPT_WHEELS - 1);
  for (const file of [
    ...names.filter((name) => CACHED.test(name) && !sound.has(name)),
    ...beyond.map((one) => one.file),
  ]) {
    await unlink(join(dir, file)).catch(() => undefined); // a wheel that cannot be removed now is tried at the next refresh
  }
}

/** What `makeTemplateIndexSource` reads and writes. */
export interface TemplateIndexSourceOptions {
  /** Node's `fetch`; tests pass a fake PyPI. */
  readonly fetch: typeof fetch;
  /** The folder the wheels are cached in (ours: `<data>/cache/templates`). */
  readonly dir: string;
}

/**
 * The templates index from PyPI: the latest `comfyui-workflow-templates-json` wheel, its sha256 checked against PyPI's, read in memory
 * and cached (the last two wheels stay). When PyPI or the download fails the newest cached wheel that still matches its sha256 serves;
 * with none the failure is thrown.
 */
export function makeTemplateIndexSource(options: TemplateIndexSourceOptions): TemplateIndexSource {
  const { fetch: fetchImpl, dir } = options;
  return async () => {
    try {
      const wheel = await pypiWheel(fetchImpl, TEMPLATES_PACKAGE);
      const cached = cachedName(wheel.version, wheel.sha256);
      const held = (await cachedWheels(dir)).find((one) => one.file === cached);
      const bytes = held?.bytes ?? (await downloadWheel(fetchImpl, wheel));
      const index = indexOf(wheel.version, bytes);
      if (held === undefined) {
        await writeAtomic(join(dir, cached), bytes);
        await trimWheels(dir, cached);
      }
      return index;
    } catch (error) {
      for (const last of await cachedWheels(dir)) {
        try {
          return indexOf(last.version, last.bytes);
        } catch {
          // A cached wheel that does not read is skipped; the next older one is tried.
        }
      }
      throw error;
    }
  };
}
