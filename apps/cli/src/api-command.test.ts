import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CALL_HEADER, pathPairFromWindows } from '@onart/contracts';

import {
  fakeStudio,
  gen,
  inputsOf,
  rpc,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { job, PROJECT } from './testing/fixtures.ts';

import type { Handler } from './testing/fake-studio.ts';
import type { Asset } from '@onart/contracts';

afterEach(stopFakeStudio);

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cli-api-'));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const ASSET: Asset = {
  id: 'ast_0123456789',
  projectId: PROJECT.id,
  sha256: 'b'.repeat(64),
  name: 'pic.png',
  format: 'png',
  width: 8,
  height: 8,
  path: pathPairFromWindows('E:\\out\\_refs\\pic.png'),
  createdAt: '2026-10-16T10:00:00.000Z',
};

/** Runs `onart api …` against `url`; `cwd` is where relative paths start. */
const api = (url: string, argv: string[]) =>
  gen(['api', ...argv], { ONART_URL: url }, undefined, { cwd: dir });

describe('onart api', () => {
  it('calls a read procedure with the input from a @file, as the call "api.<procedure>"', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/jobs/list': () => [job()] }));
    writeFileSync(join(dir, 'in.json'), '\uFEFF{"limit":3}', 'utf8');
    const run = await api(url, ['jobs.list', '--input', '@in.json']);
    expect(run).toMatchObject({ exitCode: 0, json: { result: [{ id: 'job_0123456789' }] } });
    expect(inputsOf('/rpc/jobs/list')).toEqual([{ limit: 3 }]);
    expect(seen[0]?.headers[CALL_HEADER]).toMatch(/^cli:api\.jobs\.list:/);
  });

  it('sends a change through askChange: a lost answer is exit 6, never repeated', async () => {
    let calls = 0;
    const url = await fakeStudio((request) => {
      calls += 1;
      request.socket.destroy();
    });
    const run = await api(url, ['queue.pause']);
    expect(run).toMatchObject({ exitCode: 6, json: { error: { code: 'NO_ANSWER' } } });
    expect(calls).toBe(1);
  });

  it('refuses a wrong input and an unknown procedure before any call', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/jobs/get': () => job() }));
    const wrong = await api(url, ['jobs.get', '--input', '{"id":"nope"}']);
    expect(wrong).toMatchObject({ exitCode: 1, json: { error: { code: 'INVALID_INPUT' } } });
    expect(JSON.stringify(wrong.json)).toContain('id');
    const unknown = await api(url, ['jobs.fetch']);
    expect(unknown).toMatchObject({ exitCode: 1, json: { error: { code: 'INVALID_INPUT' } } });
    expect(JSON.stringify(unknown.json)).toContain('jobs.get');
    expect(seen).toHaveLength(0);
  });

  it("sends a helper call's own sampling to the studio as given", async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/prompt/correct': () => ({ positive: 'a fox' }) }),
    );
    const input = {
      positive: 'fox',
      sampling: { temperature: 0.4, topK: 20, presencePenalty: -1 },
    };
    const sent = await api(url, ['prompt.correct', '--input', JSON.stringify(input)]);
    expect(sent).toMatchObject({ exitCode: 0, json: { result: { positive: 'a fox' } } });
    expect(inputsOf('/rpc/prompt/correct')).toEqual([input]);
  });

  it("translates a path field from the WSL or a relative form to the studio's Windows one", async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/assets/import': () => ASSET }));
    const input = { projectId: PROJECT.id, path: '/mnt/e/refs/a.png' };
    await api(url, ['assets.import', '--input', JSON.stringify(input)]);
    await api(url, ['assets.import', '--input', JSON.stringify({ ...input, path: 'pic.png' })]);
    expect(inputsOf('/rpc/assets/import')).toEqual([
      { projectId: PROJECT.id, path: 'E:\\refs\\a.png' },
      { projectId: PROJECT.id, path: `${dir}\\pic.png` },
    ]);
  });

  it('sends a @path at a file field as a multipart upload', async () => {
    writeFileSync(join(dir, 'pic.png'), 'PNGBYTES');
    const uploads: { type: string | undefined; body: string }[] = [];
    const handler: Handler = (request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        uploads.push({
          type: request.headers['content-type'],
          body: Buffer.concat(chunks).toString('latin1'),
        });
        rpc(200, ASSET)(request, response);
      });
    };
    const url = await fakeStudio(handler);
    const run = await api(url, [
      'assets.upload',
      '--input',
      JSON.stringify({ projectId: PROJECT.id, file: '@pic.png' }),
    ]);
    expect(run).toMatchObject({ exitCode: 0, json: { result: { id: 'ast_0123456789' } } });
    expect(uploads[0]?.type).toMatch(/^multipart\/form-data/);
    expect(uploads[0]?.body).toContain('PNGBYTES');
    expect(uploads[0]?.body).toContain('filename="pic.png"');
  });

  it("refuses the user's procedures and a forced stop before any call", async () => {
    const url = await fakeStudio(studioRoutes({}));
    const session = await api(url, ['frames.dragFile', '--input', '{"id":"frm_0000000000"}']);
    expect(session).toMatchObject({ exitCode: 1, json: { error: { code: 'FORBIDDEN' } } });
    const forced = await api(url, ['system.shutdown', '--input', '{"force":true}']);
    expect(forced).toMatchObject({ exitCode: 1, json: { error: { code: 'FORBIDDEN' } } });
    expect(seen).toHaveLength(0);
  });

  it('sends the user’s word on --yes and not otherwise', async () => {
    const words: (string | string[] | undefined)[] = [];
    const url = await fakeStudio((request, response) => {
      words.push(request.headers['x-onart-confirmed']);
      rpc(200, { turns: [] })(request, response);
    });
    await api(url, ['queue.clear']);
    await api(url, ['queue.clear', '--yes']);
    expect(words).toEqual([undefined, 'yes']);
  });

  it('lists the procedures of a group with effect, access and input schema, with no studio', async () => {
    const list = await gen(['api', '--list', 'frames']);
    const rows = list.json.procedures as Record<string, unknown>[];
    expect(list.exitCode).toBe(0);
    expect(rows.every((row) => String(row.procedure).startsWith('frames.'))).toBe(true);
    const byName: Record<string, Record<string, unknown>> = Object.fromEntries(
      rows.map((row) => [String(row.procedure), row]),
    );
    expect(byName['frames.list']).toMatchObject({ effect: 'read', access: 'open' });
    expect(byName['frames.purge']).toMatchObject({
      effect: 'destroy',
      access: 'open',
      needsYes: true,
    });
    expect(byName['frames.dragFile']).toMatchObject({
      access: 'user-only',
      reason: expect.any(String) as unknown,
    });
    expect(byName['frames.get']).toMatchObject({
      input: { properties: { id: { type: 'string' } } },
    });
  });
});
