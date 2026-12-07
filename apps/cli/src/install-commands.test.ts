import { afterEach, describe, expect, it } from 'vitest';

import { KEYS_PLACE } from './install-commands.ts';
import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { CATALOG_PAGE, CIVITAI_DETAIL, CIVITAI_FILE, PROFILE_MODEL } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

/** The studio's refusal of a download that needs a key none is stored for. */
const gated = () => ({
  status: 409,
  json: {
    defined: true,
    code: 'CONFLICT',
    status: 409,
    message: 'civitai/4242 needs a Civitai key',
    data: { reason: 'gated', repo: 'civitai/4242', source: 'civitai' },
  },
});

describe('onart loras install, a Civitai LoRA', () => {
  it('queues the file of the civitai/<id> repo named, by the id of its version and its file name', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/list': () => [PROFILE_MODEL],
        '/rpc/loras/hubDetail': () => CIVITAI_DETAIL,
        '/rpc/loras/download': () => ({ file: { ...CIVITAI_FILE, state: { state: 'queued' } } }),
      }),
    );

    const { exitCode, json } = await gen(
      ['loras', 'install', 'civitai/4242', '777/ink-wash.safetensors'],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ queued: ['777/ink-wash.safetensors'] });
    expect(inputsOf('/rpc/loras/download')).toEqual([
      { model: PROFILE_MODEL.id, repo: 'civitai/4242', path: '777/ink-wash.safetensors' },
    ]);
  });

  it('is refused while no Civitai key is stored, and says what the user does instead of asking for a key', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/list': () => [PROFILE_MODEL],
        '/rpc/loras/hubDetail': () => CIVITAI_DETAIL,
        '/rpc/loras/download': () => gated(),
      }),
    );

    const { exitCode, json } = await gen(['loras', 'install', 'civitai/4242'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({
      error: { code: 'CONFLICT', details: { reason: 'gated', source: 'civitai' } },
    });
    expect(JSON.stringify(json)).toContain(KEYS_PLACE);
  });

  it('with --wait reports a file Civitai turned down for want of a key as the user’s to settle, naming the key place', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/list': () => [PROFILE_MODEL],
        '/rpc/loras/hubDetail': () => CIVITAI_DETAIL,
        '/rpc/loras/download': () => ({ file: { ...CIVITAI_FILE, state: { state: 'queued' } } }),
        '/rpc/models/downloads': () => ({ downloads: [] }),
        '/rpc/models/endedDownloads': () => ({
          failed: [
            {
              catalog: 'loras',
              repo: 'civitai/4242',
              path: CIVITAI_FILE.path,
              name: 'civitai\\4242\\777\\ink-wash.safetensors',
              received: 0,
              total: CIVITAI_FILE.bytes,
              error: { reason: 'gated', message: 'The source wants a key' },
            },
          ],
          leftovers: [],
        }),
      }),
    );

    const { exitCode, json } = await gen(['loras', 'install', 'civitai/4242', '--wait'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(2);
    expect(json).toMatchObject({ error: { details: { reason: 'gated' } } });
    expect(JSON.stringify(json)).toContain(KEYS_PLACE);
  });
});

describe('onart models install, a Hugging Face repo of the catalog', () => {
  it('installs the file the row names at the commit it was read at, and queues what the studio queued', async () => {
    const id = 'hf-acme-finetune-0a1b2c3d';
    const row = {
      ...CATALOG_PAGE.items[1],
      id,
      source: 'hub',
      hub: {
        repo: 'acme/finetune',
        revision: 'd'.repeat(40),
        state: 'runs',
        runnable: 1,
        verified: false,
        likes: 0,
        downloads: 0,
      },
    };
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/models/catalog': () => ({ ...CATALOG_PAGE, items: [row] }),
        '/rpc/models/install': () => ({
          id,
          queued: [
            { target: id, role: 'checkpoint', name: 'hf\\acme\\finetune\\x.safetensors' },
            { target: id, role: 'vae', name: 'vae.safetensors' },
          ],
        }),
      }),
    );

    const { exitCode, json } = await gen(['models', 'install', id], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({
      queued: ['hf\\acme\\finetune\\x.safetensors', 'vae.safetensors'],
    });
    expect(inputsOf('/rpc/models/install')).toEqual([
      { repo: 'acme/finetune', revision: 'd'.repeat(40) },
    ]);
  });
});
