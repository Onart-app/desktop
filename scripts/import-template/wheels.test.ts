import { createHash } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { fetchWheel, TEMPLATES_VERSION, WHEELS } from './wheels.ts';

import type { CommandSpec } from '../../packages/infra/src/engine/install/types.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const BYTES = new TextEncoder().encode('a wheel');
const SHA = createHash('sha256').update(BYTES).digest('hex');

/** A fake PyPI: the JSON of a package and the wheel bytes; `listed` is the sha256 PyPI claims. */
function pypi(listed = SHA) {
  const calls: string[] = [];
  const answer = (url: string): Response => {
    if (url.endsWith('/json')) {
      return Response.json({
        urls: [
          {
            packagetype: 'sdist',
            filename: 'x.tar.gz',
            url: 'https://files.test/x.tar.gz',
            digests: { sha256: SHA },
          },
          {
            packagetype: 'bdist_wheel',
            filename: 'x-1-py3-none-any.whl',
            url: 'https://files.test/x.whl',
            digests: { sha256: listed },
          },
        ],
      });
    }
    return new Response(BYTES);
  };
  const impl: typeof fetch = (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return Promise.resolve(answer(url));
  };
  return { impl, calls };
}

describe('fetchWheel', () => {
  it('checks the sha256 PyPI lists, unzips with System32\\tar.exe and reuses the folder in the same run', async () => {
    const into = await mkdtemp(join(tmpdir(), 'wheels-'));
    dirs.push(into);
    const { impl, calls } = pypi();
    const ran: CommandSpec[] = [];
    const deps = {
      fetch: impl,
      systemRoot: 'C:\\Windows',
      run: (spec: CommandSpec) => {
        ran.push(spec);
        return Promise.resolve({ code: 0, stdout: '', stderr: '' });
      },
    };
    const folder = await fetchWheel(deps, 'core', into);
    expect(folder).toBe(join(into, 'core'));
    expect(calls[0]).toBe(`https://pypi.org/pypi/${WHEELS.core.name}/${WHEELS.core.version}/json`);
    expect(ran).toHaveLength(1);
    expect(ran[0]?.command).toBe(join('C:\\Windows', 'System32', 'tar.exe'));
    expect(ran[0]?.args).toEqual(['-xf', join(into, 'x-1-py3-none-any.whl'), '-C', folder]);
    await fetchWheel(deps, 'core', into);
    expect(calls).toHaveLength(2); // the JSON and the wheel; no second download
    expect(ran).toHaveLength(1);
  });

  it('refuses a wheel whose sha256 is not the one PyPI lists, and writes no marker', async () => {
    const into = await mkdtemp(join(tmpdir(), 'wheels-'));
    dirs.push(into);
    const deps = {
      fetch: pypi('0'.repeat(64)).impl,
      systemRoot: 'C:\\Windows',
      run: () => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
    };
    await expect(fetchWheel(deps, 'json', into)).rejects.toThrow(/PyPI lists/);
    await expect(stat(join(into, 'json', '.unzipped'))).rejects.toThrow();
  });

  it('fails when tar.exe does', async () => {
    const into = await mkdtemp(join(tmpdir(), 'wheels-'));
    dirs.push(into);
    const deps = {
      fetch: pypi().impl,
      systemRoot: 'C:\\Windows',
      run: () => Promise.resolve({ code: 1, stdout: '', stderr: 'bad zip\n' }),
    };
    await expect(fetchWheel(deps, 'core', into)).rejects.toThrow(/could not unzip.*bad zip/);
  });

  it('pins the version of the meta package', () => {
    expect(TEMPLATES_VERSION).toBe('0.11.82');
    expect(WHEELS.core.version).toBe('0.3.373');
    expect(WHEELS.json.version).toBe('0.1.108');
  });
});
