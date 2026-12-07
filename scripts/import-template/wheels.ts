/**
 * The template wheels of the importer: the pinned `comfyui-workflow-templates` packages are fetched from
 * PyPI into the importer's sandbox folder, each checked against the sha256 PyPI lists, unzipped with Windows' own
 * `tar.exe -xf` (no new dependency). Dev-time only: the studio never reaches PyPI.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  downloadWheel,
  pypiWheel,
  sha256Hex,
} from '../../packages/infra/src/template-catalog/index.ts';

import type { RunCommand } from '../../packages/infra/src/engine/install/index.ts';

/** The version of the meta package the importer pins (contracts' `COMFY_TEMPLATES_VERSION`, x3). */
export const TEMPLATES_VERSION = '0.11.82';

/** The wheels the importer reads, pinned by the meta package `comfyui-workflow-templates` 0.11.82. */
export const WHEELS = {
  core: { name: 'comfyui-workflow-templates-core', version: '0.3.373' },
  json: { name: 'comfyui-workflow-templates-json', version: '0.1.108' },
  'media-image': { name: 'comfyui-workflow-templates-media-image', version: '0.3.160' },
  'media-api': { name: 'comfyui-workflow-templates-media-api', version: '0.3.84' },
  'media-video': { name: 'comfyui-workflow-templates-media-video', version: '0.3.101' },
  'media-other': { name: 'comfyui-workflow-templates-media-other', version: '0.3.229' },
  'media-assets-01': { name: 'comfyui-workflow-templates-media-assets-01', version: '0.1.48' },
  'media-assets-02': { name: 'comfyui-workflow-templates-media-assets-02', version: '0.1.14' },
  'json-0.1.129': { name: 'comfyui-workflow-templates-json', version: '0.1.129' },
} as const;

/** A wheel key of {@link WHEELS}. */
export type WheelKey = keyof typeof WHEELS;

/**
 * The json wheels besides the pinned one that hold templates the pinned one lacks, tried in order after it; `import` reads a template
 * from the first wheel that has it and stamps that wheel's `version` on the entry.
 */
export const OLDER_WHEELS: readonly { readonly key: WheelKey; readonly version: string }[] = [
  { key: 'json-0.1.129', version: WHEELS['json-0.1.129'].version },
];

/** What fetching and unzipping need; tests pass fakes. */
export interface WheelDeps {
  readonly fetch: typeof fetch;
  readonly run: RunCommand;
  /** The Windows folder (`C:\Windows`) whose `System32\tar.exe` unzips. */
  readonly systemRoot: string;
}

/**
 * Fetches one pinned wheel, checks its sha256 against PyPI's, and unzips it into `<into>/<key>/`; returns that folder. A
 * wheel already unzipped there is reused (the sandbox folder is deleted at the end of the run, so a hit means the same run).
 */
export async function fetchWheel(deps: WheelDeps, key: WheelKey, into: string): Promise<string> {
  const target = join(into, key);
  const marker = join(target, '.unzipped');
  if (
    await readFile(marker, 'utf8').then(
      () => true,
      () => false,
    )
  ) {
    return target;
  }
  const wheel = WHEELS[key];
  const record = await pypiWheel(deps.fetch, wheel.name, wheel.version);
  const bytes = await downloadWheel(deps.fetch, record);
  const file = join(into, record.filename);
  await mkdir(target, { recursive: true });
  await writeFile(file, bytes);
  const tar = join(deps.systemRoot, 'System32', 'tar.exe');
  const result = await deps.run({
    command: tar,
    args: ['-xf', file, '-C', target],
    cwd: into,
    env: { SystemRoot: deps.systemRoot },
  });
  if (result.code !== 0) {
    throw new Error(`tar.exe could not unzip ${record.filename}: ${result.stderr.trim()}`);
  }
  await writeFile(marker, record.sha256);
  return target;
}

/** The sha256 of a file's bytes, for the core manifest's per-file check. */
export const sha256OfBytes = sha256Hex;
