/**
 * A made-up templates index and Hugging Face for the catalog of templates: the 13 shipped templates as an index would
 * hold them (the pinned workflow files), templates added beside them (SDXL's graph with a checkpoint of its own, optionally
 * broken), and a Hugging Face that holds the repos of all of them. The catalog's test and the test world share it; nothing here
 * reaches a network.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES } from '@onart/comfy-template';
import { FileRefusal } from '@onart/core';

import type { FamilySearch, FileHeaderReader, RepoLookup, RepoView } from '@onart/core';
import type { FakeRelease } from '@onart/infra/testing';

const TEMPLATES = join(
  import.meta.dirname,
  ...['..', '..', '..', '..', 'scripts', 'import-template', 'fixtures', 'templates'],
);
const PINNED = /^https:\/\/huggingface\.co\/([^/]+\/[^/]+)\/resolve\/([0-9a-f]{40})\/(.+)$/;

/** The repo and file of SDXL's checkpoint, which an added template swaps for its own. */
const SDXL = {
  repo: 'stabilityai/stable-diffusion-xl-base-1.0',
  file: 'sd_xl_base_1.0.safetensors',
};

/** A template added to a release: SDXL's graph, the checkpoint swapped for `file` of `repo`. */
export interface AddedTemplate {
  readonly name: string;
  readonly title: string;
  readonly usage: number;
  readonly date?: string;
  readonly repo: string;
  readonly file: string;
  /** Breaks or changes the workflow's text (a class the engine lacks, say). */
  readonly edit?: (text: string) => string;
}

/** A repo of the made-up Hugging Face besides the shipped ones. */
export interface HubRepo {
  readonly repo: string;
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  /** The repo asks for a login, so the catalog cannot list its template. */
  readonly gated?: boolean;
  /** Its checkpoint's VAE writes an alpha channel (four output channels instead of three). */
  readonly alpha?: boolean;
}

/** The repo of the one template the catalog's test adds. */
const NEW_REPO = 'acme/newmodel';

/** The template the catalog's test adds. */
export const NEW_TEMPLATE: AddedTemplate = {
  name: 'image_new_model',
  title: 'New Model: Text to Image',
  usage: 5,
  repo: NEW_REPO,
  file: 'new_model.safetensors',
};

/** Its repo. */
const NEW_HUB_REPO: HubRepo = {
  repo: NEW_REPO,
  file: 'new_model.safetensors',
  bytes: 4_000_000_000,
  sha256: 'ab'.repeat(32),
};

/** The 13 shipped templates as the index would hold them (the workflow files are the pinned ones). */
export function shippedRelease(version: string): FakeRelease {
  const names = TEMPLATE_ENTRIES.map((entry) => entry.manifest.catalog?.template?.name ?? '');
  return {
    version,
    rows: names.map((name, at) => ({
      name,
      title: name,
      mediaType: 'image',
      openSource: true,
      usage: 100 - at,
    })),
    workflows: Object.fromEntries(
      names.map((name) => [
        name,
        JSON.parse(readFileSync(join(TEMPLATES, `${name}.json`), 'utf8')) as unknown,
      ]),
    ),
  };
}

/** SDXL's template as another model: a checkpoint of its own. */
const templateOf = (added: AddedTemplate): unknown => {
  const text = readFileSync(join(TEMPLATES, 'image_sdxl_simple.json'), 'utf8')
    .replaceAll(SDXL.repo, added.repo)
    .replaceAll(SDXL.file, added.file);
  return JSON.parse(added.edit?.(text) ?? text) as unknown;
};

/** `release` as version `version` with `added` templates beside its own. */
export function withTemplates(
  release: FakeRelease,
  version: string,
  added: readonly AddedTemplate[],
): FakeRelease {
  return {
    version,
    rows: [
      ...release.rows,
      ...added.map((one) => ({
        name: one.name,
        title: one.title,
        mediaType: 'image',
        openSource: true,
        usage: one.usage,
        ...(one.date === undefined ? {} : { date: one.date }),
      })),
    ],
    workflows: {
      ...release.workflows,
      ...Object.fromEntries(added.map((one) => [one.name, templateOf(one)])),
    },
  };
}

/** `release` with the catalog test's new template added; `edit` may break it. */
export const withNew = (
  release: FakeRelease,
  version: string,
  edit?: (text: string) => string,
): FakeRelease =>
  withTemplates(release, version, [{ ...NEW_TEMPLATE, ...(edit === undefined ? {} : { edit }) }]);

/**
 * A Hugging Face that holds the repos of the shipped entries (read back from their pinned URLs) and `extra`. `asked` lists the
 * repos looked up; while `down.value` is set a repo of `extra` fails as a network error does.
 */
export function fakeHub(extra: readonly HubRepo[] = [NEW_HUB_REPO]): {
  lookup: RepoLookup;
  search: FamilySearch;
  /** The safetensors header of an added repo's file, as its VAE keys; the shipped files have none to read. */
  header: FileHeaderReader;
  asked: string[];
  down: { value: boolean };
} {
  const repos = new Map<
    string,
    { sha: string; gated: boolean; files: Map<string, { bytes: number; sha256: string }> }
  >();
  const hold = (
    repo: { id: string; sha: string; gated?: boolean | undefined },
    path: string,
    file: { bytes: number; sha256: string },
  ): void => {
    const held = repos.get(repo.id) ?? {
      sha: repo.sha,
      gated: repo.gated === true,
      files: new Map(),
    };
    held.files.set(path, file);
    repos.set(repo.id, held);
  };
  for (const entry of TEMPLATE_ENTRIES) {
    for (const role of Object.values(entry.manifest.sources ?? {})) {
      for (const variant of role.variants) {
        const [, repo = '', sha = '', path = ''] =
          PINNED.exec('url' in variant ? variant.url : '') ?? [];
        hold({ id: repo, sha }, decodeURIComponent(path), {
          bytes: variant.bytes,
          sha256: variant.sha256,
        });
      }
    }
  }
  for (const one of extra) {
    hold({ id: one.repo, sha: 'c'.repeat(40), gated: one.gated }, one.file, {
      bytes: one.bytes,
      sha256: one.sha256,
    });
  }
  const added = new Set(extra.map((one) => one.repo));
  const asked: string[] = [];
  const down = { value: false };
  const lookup: RepoLookup = (id) => {
    asked.push(id);
    const held = repos.get(id);
    if (down.value && added.has(id)) {
      return Promise.reject(new TypeError('fetch failed'));
    }
    if (held === undefined) {
      return Promise.reject(new FileRefusal('file-missing', `${id} is not on Hugging Face`));
    }
    const view: RepoView = {
      id,
      sha: held.sha,
      gated: held.gated,
      tags: ['license:apache-2.0'],
      files: [...held.files].map(([path, file]) => ({ path, ...file })),
    };
    return Promise.resolve(view);
  };
  // Hugging Face's search answers nothing: no model of the fake index has a base to find
  const search: FamilySearch = () => Promise.resolve([]);
  const header: FileHeaderReader = ({ sha256 }) => {
    const one = extra.find((repo) => repo.sha256 === sha256);
    return one === undefined
      ? Promise.reject(new Error('no header to read'))
      : Promise.resolve({
          'first_stage_model.decoder.head.2.weight': {
            dtype: 'F16',
            shape: [one.alpha === true ? 4 : 3, 96, 3, 3, 3],
          },
        });
  };
  return { lookup, search, header, asked, down };
}
