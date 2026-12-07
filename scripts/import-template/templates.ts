/**
 * The pinned template wheels as a store: the index, the workflow files (each checked against the sha256 of the
 * core manifest) and the thumbnails (found in the media bundle the core manifest names, fetched only when asked for).
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { fetchWheel, sha256OfBytes, TEMPLATES_VERSION } from './wheels.ts';

import type { IndexEntry, UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import type { WheelDeps, WheelKey } from './wheels.ts';

interface CoreTemplate {
  readonly id: string;
  readonly bundle: string;
  readonly assets: readonly { readonly filename: string; readonly sha256: string }[];
}

/** The pinned templates: their index, workflow files and thumbnails. */
export interface TemplateStore {
  /** Every template of `index.json` by name. */
  readonly index: ReadonlyMap<string, IndexEntry>;
  /** The templates version of the wheel a template was read from (the pinned one unless only an older wheel holds it). */
  versionOf(name: string): string;
  /** The workflow of a template and the sha256 of its file (checked against the core manifest). */
  workflow(name: string): Promise<{ ui: UiWorkflow; sha256: string }>;
  /** The path of the template's first thumbnail (`<name>-1.webp`), fetching its media bundle when needed. */
  thumbnail(name: string): Promise<string>;
}

const WALK_LIMIT = 20_000;

/** The first file called `filename` under `dir`, or `undefined` (a bounded walk). */
async function findFile(dir: string, filename: string): Promise<string | undefined> {
  const pending = [dir];
  let visited = 0;
  while (pending.length > 0 && visited < WALK_LIMIT) {
    const current = pending.pop();
    if (current === undefined) {
      break;
    }
    for (const entry of await readdir(current, { withFileTypes: true })) {
      visited += 1;
      if (entry.isDirectory()) {
        pending.push(join(current, entry.name));
      } else if (entry.name === filename) {
        return join(current, entry.name);
      }
    }
  }
  return undefined;
}

/** One json wheel opened: the version it stands for, its templates folder and its index. */
interface Source {
  readonly version: string;
  readonly templates: string;
  readonly index: ReadonlyMap<string, IndexEntry>;
}

/** Opens an unzipped json wheel. */
async function openSource(folder: string, version: string): Promise<Source> {
  const templates = join(folder, 'comfyui_workflow_templates_json', 'templates');
  const categories = JSON.parse(await readFile(join(templates, 'index.json'), 'utf8')) as {
    templates: IndexEntry[];
  }[];
  const index = new Map(
    categories.flatMap((category) => category.templates).map((one) => [one.name, one]),
  );
  return { version, templates, index };
}

/**
 * Fetches (or reuses) the json and core wheels under `dir` and opens them as a store. A template the pinned json wheel lacks is read
 * from the first of `older` that has it (those wheels' own sha256 is PyPI's, checked at the fetch; the core manifest lists the pinned
 * set only), and `versionOf` names the wheel each template came from.
 */
export async function openStore(
  deps: WheelDeps,
  dir: string,
  older: readonly { readonly key: WheelKey; readonly version: string }[] = [],
): Promise<TemplateStore> {
  const core = await fetchWheel(deps, 'core', dir);
  const pinned = await openSource(await fetchWheel(deps, 'json', dir), TEMPLATES_VERSION);
  const sources = [pinned];
  for (const wheel of older) {
    sources.push(await openSource(await fetchWheel(deps, wheel.key, dir), wheel.version));
  }
  const sourceOf = new Map<string, Source>();
  for (const source of sources.toReversed()) {
    source.index.forEach((_, name) => sourceOf.set(name, source));
  }
  const manifest = JSON.parse(
    await readFile(join(core, 'comfyui_workflow_templates_core', 'manifest.json'), 'utf8'),
  ) as { templates: CoreTemplate[] };
  const coreOf = new Map(manifest.templates.map((one) => [one.id, one]));
  const index = new Map(sources.toReversed().flatMap((source) => [...source.index]));
  return {
    index,
    versionOf: (name) => sourceOf.get(name)?.version ?? TEMPLATES_VERSION,
    workflow: async (name) => {
      const source = sourceOf.get(name) ?? pinned;
      const bytes = await readFile(join(source.templates, `${name}.json`));
      const sha256 = sha256OfBytes(bytes);
      const listed = coreOf.get(name)?.assets.find((asset) => asset.filename === `${name}.json`);
      if (source === pinned && listed?.sha256 !== sha256) {
        throw new Error(
          `${name}.json: sha256 ${sha256} is not the ${listed?.sha256 ?? 'unlisted'} of the core manifest`,
        );
      }
      return { ui: JSON.parse(bytes.toString('utf8')) as UiWorkflow, sha256 };
    },
    thumbnail: async (name) => {
      const record = coreOf.get(name);
      const asset = record?.assets.find((one) => one.filename.endsWith('.webp'));
      if (record === undefined || asset === undefined) {
        throw new Error(`${name} has no thumbnail in the core manifest`);
      }
      const bundle = await fetchWheel(deps, record.bundle as WheelKey, dir);
      const found = await findFile(bundle, asset.filename);
      if (found === undefined) {
        throw new Error(`${asset.filename} is not in the ${record.bundle} wheel`);
      }
      const bytes = await readFile(found);
      if (sha256OfBytes(bytes) !== asset.sha256) {
        throw new Error(`${asset.filename}: sha256 is not the core manifest's`);
      }
      return found;
    },
  };
}
