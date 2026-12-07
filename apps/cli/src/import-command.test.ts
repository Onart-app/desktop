import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME, PROJECT, THREAD } from './testing/fixtures.ts';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gen-import-'));
});
afterEach(async () => {
  rmSync(dir, { recursive: true, force: true });
  await stopFakeStudio();
});

/** A studio that adds the first file of a call, finds the second already there and refuses the rest. */
const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/frames/import': (input) => {
        const { files } = input as { files: { name: string }[] };
        return {
          turnId: 'trn_0123456789',
          items: files.map(({ name }, at) =>
            at === 0
              ? { kind: 'added', name, frame: FRAME }
              : at === 1
                ? { kind: 'existing', name, frame: FRAME }
                : { kind: 'refused', name, reason: 'format' },
          ),
        };
      },
    }),
  );

const file = (name: string, bytes = 'x'): string => {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return path;
};

describe('onart import', () => {
  it('sends the files in one call as the given author and prints one item per file, in order', async () => {
    const url = await studio();
    const paths = ['a.png', 'b.png', 'c.txt'].map((name) => file(name));
    const { exitCode, json, stderr } = await gen(
      ['import', ...paths, '--project', 'demo', '--author', 'agent:fern'],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/frames/import')).toEqual([
      {
        projectId: PROJECT.id,
        author: 'agent:fern',
        files: [
          { name: 'a.png', size: 1 },
          { name: 'b.png', size: 1 },
          { name: 'c.txt', size: 1 },
        ],
      },
    ]);
    expect(json).toMatchObject({
      projectId: PROJECT.id,
      turnIds: ['trn_0123456789'],
      items: [{ kind: 'added' }, { kind: 'existing' }, { kind: 'refused', reason: 'format' }],
    });
    expect(stderr).toMatch(/1 added, 1 already there, 1 refused/);
  });

  it('names the thread when asked and refuses a missing file or project before any call', async () => {
    const url = await studio();
    const one = file('a.png');
    await gen(['import', one, '--project', 'demo', '--thread', 'coins'], { ONART_URL: url });
    const missing = await gen(['import', join(dir, 'nope.png'), '--project', 'demo'], {
      ONART_URL: url,
    });
    const noProject = await gen(['import', one], { ONART_URL: url });

    expect(inputsOf('/rpc/threads/ensure')).toEqual([{ projectId: PROJECT.id, slug: 'coins' }]);
    expect(inputsOf('/rpc/frames/import')).toMatchObject([{ threadId: THREAD.id }]);
    expect([missing.exitCode, noProject.exitCode]).toEqual([1, 1]);
    expect(inputsOf('/rpc/frames/import')).toHaveLength(1);
  });

  it('packs more than 20 files into several calls and keeps the order', async () => {
    const url = await studio();
    const paths = Array.from({ length: 21 }, (_, n) => file(`${String(n).padStart(2, '0')}.png`));
    const { exitCode, json } = await gen(['import', ...paths, '--project', 'demo'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(0);
    expect(
      inputsOf('/rpc/frames/import').map((call) => (call as { files: unknown[] }).files.length),
    ).toEqual([20, 1]);
    const { items } = json as { items: { name: string }[] };
    expect(items.map((item) => item.name)).toEqual(paths.map((path) => basename(path)));
  });

  it('exits 1 with the items when no file was added or found', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/frames/import': () => ({
          turnId: null,
          items: [{ kind: 'refused', name: 'a.png', reason: 'unreadable' }],
        }),
      }),
    );
    const { exitCode, json } = await gen(['import', file('a.png'), '--project', 'demo'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({
      error: { code: 'INVALID_INPUT', details: { items: [{ reason: 'unreadable' }] } },
    });
  });
});
