import { createServer } from 'node:http';

import { afterEach, describe, expect, it } from 'vitest';

import { orpcStudioApi } from './studio-api.ts';
import { statusOf } from './testing/fakes-tray.ts';

import type { Server } from 'node:http';

const servers: Server[] = [];

/** What the fake studio saw of one request. */
interface Seen {
  readonly method: string | undefined;
  readonly url: string | undefined;
  readonly client: string | string[] | undefined;
}

/** A fake studio on a free port: `answer` decides the status and the body of every request. */
const serve = async (
  answer: (url: string) => { status: number; body: unknown },
  seen: Seen[] = [],
): Promise<string> => {
  const created = createServer((request, response) => {
    const { status, body } = answer(request.url ?? '');
    seen.push({
      method: request.method,
      url: request.url,
      client: request.headers['x-onart-client'],
    });
    request.resume();
    request.on('end', () => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    });
  });
  servers.push(created);
  await new Promise<void>((resolve) => created.listen(0, '127.0.0.1', resolve));
  const address = created.address();
  return `http://127.0.0.1:${typeof address === 'object' && address !== null ? String(address.port) : '0'}`;
};

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
      server.closeAllConnections();
    });
  }
});

describe('orpcStudioApi', () => {
  it('reads system.status over the RPC prefix with the client header', async () => {
    const seen: Seen[] = [];
    const status = statusOf({ queued: 2 });
    const origin = await serve(() => ({ status: 200, body: { json: status } }), seen);

    expect(await orpcStudioApi(() => origin).status()).toEqual(status);
    expect(seen).toEqual([{ method: 'POST', url: '/rpc/system/status', client: 'shell' }]);
  });

  it('reads whether the anonymous session lives from anonymous.status, and «no answer» as undefined', async () => {
    const seen: Seen[] = [];
    const origin = await serve(
      () => ({ status: 200, body: { json: { active: true, unsaved: 2 } } }),
      seen,
    );

    expect(await orpcStudioApi(() => origin).anonymousActive()).toBe(true);
    expect(seen).toEqual([{ method: 'POST', url: '/rpc/anonymous/status', client: 'shell' }]);
    expect(await orpcStudioApi(() => 'http://127.0.0.1:1').anonymousActive()).toBeUndefined();
  });

  it('counts the downloads in flight from models.downloads, and reads «no answer» as undefined', async () => {
    const seen: Seen[] = [];
    const origin = await serve(
      () => ({ status: 200, body: { json: { downloads: [{}, {}, {}] } } }),
      seen,
    );
    expect(await orpcStudioApi(() => origin).downloads()).toBe(3);
    expect(seen).toEqual([{ method: 'POST', url: '/rpc/models/downloads', client: 'shell' }]);
    expect(await orpcStudioApi(() => 'http://127.0.0.1:1').downloads()).toBeUndefined();
  });

  it('reads «no answer» for a refused connection or an error status', async () => {
    const origin = await serve(() => ({ status: 503, body: 'starting' }));
    expect(await orpcStudioApi(() => origin).status()).toBeUndefined();
    expect(await orpcStudioApi(() => 'http://127.0.0.1:1').status()).toBeUndefined();
  });

  it('calls memory.unload for every part and gives the answer back', async () => {
    const seen: Seen[] = [];
    const answer = { started: [], refused: [] };
    const origin = await serve(() => ({ status: 200, body: { json: answer } }), seen);
    expect(await orpcStudioApi(() => origin).unloadAll()).toEqual(answer);
    expect(seen).toEqual([{ method: 'POST', url: '/rpc/memory/unload', client: 'shell' }]);
  });

  it('calls memory.load for the chosen set and gives the answer back', async () => {
    const seen: Seen[] = [];
    const answer = { started: [], refused: [] };
    const origin = await serve(() => ({ status: 200, body: { json: answer } }), seen);
    expect(await orpcStudioApi(() => origin).loadChosen()).toEqual(answer);
    expect(seen).toEqual([{ method: 'POST', url: '/rpc/memory/load', client: 'shell' }]);
  });

  it('lets the server’s refusal of memory.load reach the caller', async () => {
    const origin = await serve(() => ({
      status: 409,
      body: { json: { defined: true, code: 'CONFLICT', status: 409, message: 'a job runs' } },
    }));
    await expect(orpcStudioApi(() => origin).loadChosen()).rejects.toThrow();
  });

  it('lets the server’s refusal of memory.unload reach the caller', async () => {
    const origin = await serve(() => ({
      status: 409,
      body: { json: { defined: true, code: 'CONFLICT', status: 409, message: 'a job runs' } },
    }));
    await expect(orpcStudioApi(() => origin).unloadAll()).rejects.toThrow();
  });

  it('reads frames.get and answers the image path of the frame', async () => {
    const seen: Seen[] = [];
    const origin = await serve(
      () => ({
        status: 200,
        body: {
          json: { files: { image: { win: 'E:\\Gallery\\a.png', wsl: '/mnt/e/Gallery/a.png' } } },
        },
      }),
      seen,
    );
    expect(await orpcStudioApi(() => origin).framePath('frm_0123456789')).toBe(
      'E:\\Gallery\\a.png',
    );
    expect(seen).toEqual([{ method: 'POST', url: '/rpc/frames/get', client: 'shell' }]);
  });

  it('asks frames.dragFile for the file of an OS drag and answers its path', async () => {
    const seen: Seen[] = [];
    const origin = await serve(
      () => ({
        status: 200,
        body: {
          json: {
            path: {
              win: 'E:\\Data\\anonymous\\wsp\\drag\\a.png',
              wsl: '/mnt/e/Data/anonymous/wsp/drag/a.png',
            },
          },
        },
      }),
      seen,
    );
    expect(await orpcStudioApi(() => origin).dragPath('frm_0123456789')).toBe(
      'E:\\Data\\anonymous\\wsp\\drag\\a.png',
    );
    expect(seen).toEqual([{ method: 'POST', url: '/rpc/frames/dragFile', client: 'shell' }]);
  });

  it('answers undefined for an unknown frame and lets any other failure reach the caller', async () => {
    const unknown = await serve(() => ({
      status: 404,
      body: { json: { defined: true, code: 'NOT_FOUND', status: 404, message: 'no such frame' } },
    }));
    expect(await orpcStudioApi(() => unknown).framePath('frm_0123456789')).toBeUndefined();
    const broken = await serve(() => ({ status: 500, body: 'oops' }));
    await expect(orpcStudioApi(() => broken).framePath('frm_0123456789')).rejects.toThrow();
    await expect(
      orpcStudioApi(() => 'http://127.0.0.1:1').framePath('frm_0123456789'),
    ).rejects.toThrow();
  });

  it('asks settings.dataFolderCheck with the path and reads the verdict', async () => {
    const seen: Seen[] = [];
    const verdict = { ok: true, path: 'F:\\Art', kind: 'onart', projects: 2, frames: 40 };
    const origin = await serve(() => ({ status: 200, body: { json: verdict } }), seen);

    expect(await orpcStudioApi(() => origin).dataFolderCheck('F:\\Art')).toEqual(verdict);
    expect(seen[0]?.url).toBe('/rpc/settings/dataFolderCheck');
    expect(seen[0]?.client).toBe('shell');
  });
});
