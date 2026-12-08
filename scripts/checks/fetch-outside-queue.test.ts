import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  EXEMPTIONS,
  fetchRefusals,
  readFetches,
  scannedFiles,
  tableProblems,
} from './fetch-outside-queue.ts';

import type { Exemption } from './fetch-outside-queue.ts';

const REPO = join(import.meta.dirname, '..', '..');

let repo = '';

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'fetch-check-'));
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

/** Puts a file in the scratch repository. */
const put = (path: string, text: string): void => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};

/** The rules the refusals of the scratch repository name, by file. */
const refused = (exemptions: readonly Exemption[] = []): string[] =>
  fetchRefusals(repo, exemptions).map((line) => line.split(';')[0] ?? line);

describe('the fetch guard', () => {
  it('refuses a fetcher imported outside the queue, naming file, line and rule, and says the way', () => {
    put(
      'packages/infra/src/update/rogue.ts',
      "import { x } from './x.ts';\nimport { nodeFetch } from '../models/node-fetch.ts';\nvoid nodeFetch;\n",
    );
    const lines = fetchRefusals(repo, []);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^packages\/infra\/src\/update\/rogue\.ts:2 fetcher-outside-queue: nodeFetch; .*ActFiles/,
    );
  });

  it('lets the queue’s own downloader and the chain’s builder import a fetcher', () => {
    put(
      'packages/infra/src/models/model-downloader.ts',
      "import { nodeFetch } from './node-fetch.ts';\nvoid nodeFetch;\n",
    );
    put(
      'apps/server/src/download-space.ts',
      "import { makeModelDownloader } from '@onart/infra';\nvoid makeModelDownloader;\n",
    );
    expect(refused()).toEqual([]);
  });

  it.each([
    [
      'https.get',
      "import https from 'node:https';\nhttps.get('https://x.test/a', () => undefined);\n",
    ],
    [
      'a named request',
      "import { request } from 'node:https';\nrequest('https://x.test/a', () => undefined);\n",
    ],
    [
      'net.fetch of the shell',
      "import { net } from 'electron';\nvoid net.fetch('https://x.test/a');\n",
    ],
    [
      'downloadURL',
      "declare const win: { downloadURL(url: string): void };\nwin.downloadURL('https://x.test/a');\n",
    ],
    ['undici', "import { fetch } from 'undici';\nvoid fetch;\n"],
    [
      'curl in a spawn',
      "import { spawn } from 'node:child_process';\nspawn('curl', ['-O', 'https://x.test/a']);\n",
    ],
    [
      'Invoke-WebRequest in a spawn',
      "import { execFile } from 'node:child_process';\nexecFile('powershell', ['-Command', 'Invoke-WebRequest https://x.test/a']);\n",
    ],
  ])('refuses a transport: %s', (_name, text) => {
    put('apps/shell/src/rogue.ts', text);
    expect(refused().map((line) => line.split(' ')[1])).toContain('transport:');
  });

  it('lets the downloader’s own transport file open connections', () => {
    put(
      'packages/infra/src/models/node-fetch.ts',
      "import { request } from 'node:https';\nrequest('https://x.test/a', () => undefined);\n",
    );
    expect(refused()).toEqual([]);
  });

  it.each([
    ['uv python install', "run(['uv', 'python', 'install', '3.12']);\n"],
    ['pip sync', "run(['pip', 'sync', 'lock.txt']);\n"],
    ['git clone', "run(['git', 'clone', 'https://x.test/r.git']);\n"],
    ['a command line in an exec', "exec('uv pip compile in.txt');\n"],
  ])('refuses a child process that downloads: %s', (_name, text) => {
    put(
      'packages/infra/src/engine/rogue.ts',
      `declare const run: (a: string[]) => void;\ndeclare const exec: (a: string) => void;\n${text}`,
    );
    expect(refused().map((line) => line.split(' ')[1])).toContain('child-download:');
  });

  it('refuses uv fetching in the engine install’s own steps: no file is an exception', () => {
    put(
      'packages/infra/src/engine/install/steps.ts',
      "declare const run: (a: string[]) => void;\nrun(['python', 'install', '3.12']);\n",
    );
    expect(refused().map((line) => line.split(' ')[1])).toEqual(['child-download:']);
  });

  it('lets uv run offline, from the files the chain fetched', () => {
    put(
      'packages/infra/src/engine/install/steps.ts',
      [
        'declare const run: (a: string[]) => void;',
        "run(['python', 'install', '3.12', '--offline']);",
        "run(['pip', 'sync', 'lock.txt', '--offline', '--no-index']);",
        '',
      ].join('\n'),
    );
    expect(refused()).toEqual([]);
  });

  const writing = [
    "import { writeFile } from 'node:fs/promises';",
    'export const save = async (url: string): Promise<void> => {',
    '  const answer = await fetch(url);',
    "  await writeFile('out.bin', Buffer.from(await answer.arrayBuffer()));",
    '};',
    '',
  ].join('\n');

  it('refuses a fetch whose body is written to disk', () => {
    put('packages/infra/src/cache/rogue.ts', writing);
    expect(refused()).toEqual([
      'packages/infra/src/cache/rogue.ts:3 fetch-to-disk: fetch(…) written to disk',
    ]);
  });

  it('lets a loopback fetch, a fetch with no write, and a write with no fetch through', () => {
    put(
      'packages/infra/src/cache/loopback.ts',
      writing.replace('fetch(url)', 'fetch(`http://127.0.0.1:${url}/x`)'),
    );
    put(
      'packages/infra/src/cache/read-only.ts',
      'export const read = async (url: string): Promise<string> => (await fetch(url)).text();\n',
    );
    put(
      'packages/infra/src/cache/writer.ts',
      "import { writeFile } from 'node:fs/promises';\nexport const w = (): Promise<void> => writeFile('a', 'b');\n",
    );
    expect(refused()).toEqual([]);
  });

  it('lets a classed exemption fetch to disk, and refuses a stale one', () => {
    put('packages/infra/src/cache/classed.ts', writing);
    put('packages/infra/src/cache/other.ts', 'export const other = 1;\n');
    const classed: Exemption = {
      file: 'packages/infra/src/cache/classed.ts',
      class: 'image',
      why: 'a picture',
    };
    expect(refused([classed])).toEqual([]);
    const stale: Exemption = { ...classed, file: 'packages/infra/src/cache/other.ts' };
    expect(refused([classed, stale])).toEqual([
      'packages/infra/src/cache/other.ts: the exemption is stale, no fetch of it needs it',
    ]);
  });

  it('refuses an exemption with no class in the table, and one of a file that is gone', () => {
    put('packages/infra/src/cache/classed.ts', writing);
    const unclassed = {
      file: 'packages/infra/src/cache/classed.ts',
      class: 'misc',
      why: 'x',
    } as unknown as Exemption;
    const gone: Exemption = { file: 'packages/infra/src/cache/gone.ts', class: 'json', why: 'x' };
    const problems = tableProblems(repo, [unclassed, gone], new Set());
    expect(problems[0]).toMatch(/class "misc"/);
    expect(problems[1]).toMatch(/gone/);
  });

  it('reads the product’s code only: not tests, testing folders, fakes or the engine-install tooling', () => {
    const rogue = "import { nodeFetch } from '../x.ts';\nvoid nodeFetch;\n";
    put('apps/server/src/a.test.ts', rogue);
    put('apps/server/src/testing/b.ts', rogue);
    put('apps/server/src/fake-c.ts', rogue);
    put('scripts/engine-install/record-files.ts', rogue);
    put('apps/server/src/real.ts', rogue);
    expect(scannedFiles(repo)).toEqual(['apps/server/src/real.ts']);
  });

  it('reads a bare source text the way the tree is read', () => {
    expect(readFetches('apps/web/src/x.ts', "const r = await fetch('/api/x');\n", [])).toEqual([]);
  });

  it('passes on the tree, with only its classed exemptions', () => {
    expect(fetchRefusals(REPO)).toEqual([]);
    expect(EXEMPTIONS.every((one) => one.why !== '')).toBe(true);
  });
});
