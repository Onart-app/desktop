import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { PROJECT, THREAD } from './testing/fixtures.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cli-post-'));
});
afterEach(async () => {
  await stopFakeStudio();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const AT = '2026-10-17T09:00:00.000Z';
const PATH = { win: 'E:\\out\\main\\fur_s1.png', wsl: '/mnt/e/out/main/fur_s1.png' };

const pickFrame = () => ({
  id: 'frm_0123456789',
  name: 'fur_s1',
  turnId: 'trn_0123456789',
  vote: 'like',
  status: 'active',
  comment: null,
  path: PATH,
});

describe('onart post', () => {
  const posted = (over: Record<string, unknown> = {}) => ({
    turn: {
      kind: 'note',
      id: 'trn_aaaaaaaaaa',
      projectId: PROJECT.id,
      threadId: THREAD.id,
      author: 'agent:cli',
      message: 'three variants',
      createdAt: AT,
      frameIds: ['frm_0123456789'],
      aboutTurnId: 'trn_0123456789',
      ...over,
    },
    frames: [pickFrame()],
  });

  const studio = () =>
    fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
        '/rpc/turns/post': () => posted(),
      }),
    );

  it('posts a message with frames and an about turn and prints { turnId, threadId, about, frames }', async () => {
    const url = await studio();

    const { exitCode, json } = await gen(
      [
        'post',
        '--project',
        'sandbox',
        '--message',
        'three variants',
        '--frame',
        'frm_0123456789',
        '--frame',
        'frm_9876543210',
        '--about',
        'trn_0123456789',
        '--thread',
        'red-scarf',
      ],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(json).toEqual({
      turnId: 'trn_aaaaaaaaaa',
      threadId: THREAD.id,
      about: 'trn_0123456789',
      frames: [pickFrame()],
    });
    expect(inputsOf('/rpc/turns/post')).toEqual([
      {
        projectId: PROJECT.id,
        thread: 'red-scarf',
        author: 'agent:cli',
        message: 'three variants',
        frameIds: ['frm_0123456789', 'frm_9876543210'],
        about: 'trn_0123456789',
      },
    ]);
  });

  it('reads the message from a file, and from stdin with -', async () => {
    const url = await studio();
    const file = join(dir, 'note.txt');
    writeFileSync(file, '\uFEFFLínea uno\nLínea dos\n');

    const fromFile = await gen(
      ['post', '--project', 'sandbox', '--message-file', file, '--author', 'agent:claude'],
      {
        ONART_URL: url,
      },
    );
    const fromStdin = await gen(
      ['post', '--project', 'sandbox', '--message-file', '-'],
      { ONART_URL: url },
      undefined,
      {
        readStdin: () => Promise.resolve('desde stdin\n'),
      },
    );

    expect(fromFile.exitCode).toBe(0);
    expect(fromStdin.exitCode).toBe(0);
    expect(inputsOf('/rpc/turns/post')).toEqual([
      expect.objectContaining({ message: 'Línea uno\nLínea dos', author: 'agent:claude' }),
      expect.objectContaining({ message: 'desde stdin', author: 'agent:cli' }),
    ]);
  });

  it('prints about as null for a standalone note', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
        '/rpc/turns/post': () => ({
          ...posted(),
          turn: { ...posted().turn, aboutTurnId: undefined },
        }),
      }),
    );

    const { json } = await gen(['post', '--project', 'sandbox', '--message', 'x'], {
      ONART_URL: url,
    });

    expect(json).toMatchObject({ about: null });
  });

  it('refuses before any call: no message, both sources, a user author, a bad frame or turn', async () => {
    const url = await studio();
    for (const argv of [
      ['post'],
      ['post', '--message', ''],
      ['post', '--message', 'a', '--message-file', 'x.txt'],
      ['post', '--message', 'a', '--author', 'user'],
      ['post', '--message', 'a', '--frame', 'nope'],
      ['post', '--message', 'a', '--about', 'frm_0123456789'],
      ['post', '--message', 'a', '--thread', 'A B'],
      ['post', '--message-file', join(dir, 'missing.txt')],
      ['post', '--message', 'a'.repeat(4001)],
    ]) {
      const { exitCode } = await gen(argv, { ONART_URL: url });
      expect(exitCode, argv.join(' ').slice(0, 60)).toBe(1);
    }
    expect(inputsOf('/rpc/turns/post')).toEqual([]);
  });

  it('passes a studio refusal on with its exit code', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
        '/rpc/turns/post': () =>
          appError('INVALID_INPUT', 400, 'Frame frm_x belongs to another project'),
      }),
    );

    const { exitCode, json } = await gen(
      ['post', '--project', 'sandbox', '--message', 'x', '--frame', 'frm_0123456789'],
      {
        ONART_URL: url,
      },
    );

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });
});
