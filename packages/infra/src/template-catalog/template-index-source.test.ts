import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFakePypi } from './fake-pypi.ts';
import { downloadWheel, MAX_WHEEL_BYTES } from './pypi.ts';
import { makeTemplateIndexSource } from './template-index-source.ts';

import type { FakeRelease } from './fake-pypi.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-template-index-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const release = (version: string, names: string[]): FakeRelease => ({
  version,
  rows: names.map((name) => ({ name, title: name, mediaType: 'image' })),
  workflows: Object.fromEntries(names.map((name) => [name, { nodes: [{ id: 1, type: name }] }])),
});

describe('makeTemplateIndexSource', () => {
  it('reads the latest wheel from PyPI: the rows of the index and each workflow with the sha256 of its file', async () => {
    const pypi = makeFakePypi();
    pypi.publish(release('0.2.0', ['a', 'b']));
    const index = await makeTemplateIndexSource({ fetch: pypi.fetch, dir })();
    expect(index.version).toBe('0.2.0');
    expect(index.entries.map((row) => row.name)).toEqual(['a', 'b']);
    expect(index.workflow('a')?.ui.nodes?.[0]?.type).toBe('a');
    expect(index.workflow('a')?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(index.workflow('none')).toBeUndefined();
  });

  it('serves the last wheel when PyPI is out of reach, and refuses a wheel that is not the one PyPI lists', async () => {
    const pypi = makeFakePypi();
    pypi.publish(release('0.2.0', ['a']));
    const source = makeTemplateIndexSource({ fetch: pypi.fetch, dir });
    await source();
    pypi.offline = true;
    expect((await source()).version).toBe('0.2.0');

    const empty = mkdtempSync(join(tmpdir(), 'infra-template-index-'));
    try {
      pypi.offline = false;
      pypi.wrongSha = true;
      await expect(makeTemplateIndexSource({ fetch: pypi.fetch, dir: empty })()).rejects.toThrow(
        /PyPI lists/,
      );
      expect(readdirSync(empty)).toEqual([]);
    } finally {
      rmSync(empty, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it('keeps the last two wheels on disk and reads the cached one again without a download', async () => {
    const pypi = makeFakePypi();
    const source = makeTemplateIndexSource({ fetch: pypi.fetch, dir });
    for (const version of ['0.1.0', '0.2.0', '0.3.0']) {
      pypi.publish(release(version, ['a']));
      await source();
    }
    expect(readdirSync(dir)).toHaveLength(2);
    const downloads = pypi.calls.filter((url) => url.endsWith('.whl')).length;
    await source();
    expect(pypi.calls.filter((url) => url.endsWith('.whl'))).toHaveLength(downloads);
  });

  it('removes a cached wheel whose sha256 no longer matches its name', async () => {
    const damaged = join(dir, `0.0.1-${'a'.repeat(64)}.whl`);
    writeFileSync(damaged, 'not that wheel');
    const pypi = makeFakePypi();
    pypi.publish(release('0.2.0', ['a']));
    await makeTemplateIndexSource({ fetch: pypi.fetch, dir })();
    expect(existsSync(damaged)).toBe(false);
  });
});

describe('downloadWheel', () => {
  const wheel = { name: 'x', version: '1', filename: 'x.whl', url: 'https://x/x.whl', sha256: '' };

  it('refuses a wheel by its content-length before reading any of it', async () => {
    let pulls = 0;
    const body = new ReadableStream({
      pull() {
        pulls += 1;
      },
    });
    const answer = new Response(body, {
      headers: { 'content-length': String(MAX_WHEEL_BYTES + 1) },
    });
    await expect(downloadWheel(() => Promise.resolve(answer), wheel)).rejects.toThrow(/larger/);
    expect(pulls).toBeLessThanOrEqual(1);
  });

  it('stops reading at the cap when no length is declared', async () => {
    const chunk = new Uint8Array(MAX_WHEEL_BYTES / 4);
    let pulls = 0;
    const body = new ReadableStream({
      pull(controller) {
        pulls += 1;
        controller.enqueue(chunk);
      },
    });
    await expect(downloadWheel(() => Promise.resolve(new Response(body)), wheel)).rejects.toThrow(
      /larger/,
    );
    expect(pulls).toBeLessThan(10);
  });
});
