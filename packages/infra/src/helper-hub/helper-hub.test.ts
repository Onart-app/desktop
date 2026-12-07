import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeHelperFolders, placedHelper } from './folders.ts';
import { makeHelperPictures } from './pictures.ts';
import { makeHelperWeb } from './web-client.ts';

let base: string;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'helper-hub-'));
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const place = (root: string, path: string, size: number): string => {
  const file = join(root, ...path.split('/'));
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, Buffer.alloc(size, 1));
  return file;
};

describe('the helper folders', () => {
  it('lists the weight files of a kind in the engine’s order, the first root’s copy of a name only, and never hashes', async () => {
    const desktop = join(base, 'desktop');
    const own = join(base, 'own');
    place(desktop, 'upscale_models/4x_a.pth', 3);
    place(desktop, 'upscale_models/notes.txt', 3);
    const shadowed = place(own, 'upscale_models/4x_a.pth', 4);
    const nested = place(own, 'upscale_models/hf/o/r/x2.safetensors', 5);
    place(own, 'background_removal/ckpt_base.pth', 6);
    const info = statSync(nested);
    const folders = makeHelperFolders({
      roots: () => [
        { path: desktop, readOnly: true },
        { path: own, readOnly: false },
      ],
      hashes: () =>
        Promise.resolve({
          // a record for the right size and mtime is used; one for another size is not
          [nested.toLowerCase()]: {
            sizeBytes: info.size,
            mtimeMs: Math.floor(info.mtimeMs),
            sha256: 'a'.repeat(64),
          },
          [shadowed.toLowerCase()]: { sizeBytes: 999, mtimeMs: 1, sha256: 'b'.repeat(64) },
        }),
    });

    const found = await folders.list('upscaler');

    expect(found.map((file) => [file.file, file.readOnly, file.bytes, file.sha256])).toEqual([
      ['4x_a.pth', true, 3, undefined],
      ['hf/o/r/x2.safetensors', false, 5, 'a'.repeat(64)],
    ]);
    expect((await folders.list('cutout')).map((file) => file.file)).toEqual(['ckpt_base.pth']);
    expect(
      placedHelper([{ path: own, readOnly: false }], 'upscale_models', 'hf/o/r/x2.safetensors'),
    ).toEqual({
      folder: 'upscale_models/hf/o/r',
      bytes: 5,
    });
    expect(
      placedHelper([{ path: own, readOnly: false }], 'upscale_models', 'gone.pth'),
    ).toBeUndefined();
  });
});

describe('the helper lists', () => {
  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const SHA = 'c'.repeat(64);
  const COMMIT = 'd'.repeat(40);

  it('reads OpenModelDB’s list, skipping a model out of shape, and a GitHub tree at the commit of the default branch', async () => {
    const seen: string[] = [];
    const web = makeHelperWeb({
      fetch: (input) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        seen.push(url);
        if (url.endsWith('/models.json')) {
          return Promise.resolve(
            json({
              '4x-Good': {
                name: '4x Good',
                author: ['a', 'b'],
                architecture: 'ESRGAN',
                scale: 4,
                images: [
                  {
                    type: 'paired',
                    LR: 'https://imgsli.com/i/a.jpg',
                    SR: 'https://imgsli.com/i/b.jpg',
                    caption: ' Case ',
                  },
                  {
                    type: 'paired',
                    LR: 'https://imgsli.com/i/c.jpg',
                    SR: 'https://evil.test/d.jpg',
                  },
                  { type: 'standalone', url: 'http://i.imgur.com/e.png' },
                  { type: 'standalone', url: 'https://i.imgur.com/f.png' },
                  { type: 'video', url: 5 },
                ],
                resources: [
                  {
                    platform: 'pytorch',
                    type: 'pth',
                    size: 10,
                    sha256: SHA,
                    urls: ['https://x.test/a.pth'],
                  },
                  { platform: 'pytorch', type: 'pth', size: -1, sha256: 'short', urls: [] },
                ],
              },
              broken: { name: 5 },
            }),
          );
        }
        if (url.endsWith('/repos/o/r')) {
          return Promise.resolve(json({ default_branch: 'main' }));
        }
        if (url.endsWith('/git/ref/heads/main')) {
          return Promise.resolve(json({ object: { sha: COMMIT } }));
        }
        return Promise.resolve(
          json({
            tree: [
              { path: 'taesd_decoder.pth', type: 'blob', sha: 'e'.repeat(40), size: 99 },
              { path: 'models', type: 'tree', sha: 'f'.repeat(40) },
            ],
          }),
        );
      },
      modelsUrl: 'https://omdb.test/models.json',
      githubUrl: 'https://api.test',
    });

    const models = await web.openModelDb();
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({
      id: '4x-Good',
      author: 'a, b',
      architecture: 'esrgan',
      resources: [{ platform: 'pytorch', bytes: 10, sha256: SHA }],
      // only examples on a known picture host over https are kept, a pair whole or not at all
      pictures: [
        {
          before: 'https://imgsli.com/i/a.jpg',
          after: 'https://imgsli.com/i/b.jpg',
          caption: 'Case',
        },
        { after: 'https://i.imgur.com/f.png' },
      ],
    });
    expect(await web.githubTree('o/r')).toEqual({
      repo: 'o/r',
      commit: COMMIT,
      files: [{ path: 'taesd_decoder.pth', bytes: 99, blob: 'e'.repeat(40) }],
    });
    expect(seen.some((url) => url.endsWith(`/git/trees/${COMMIT}`))).toBe(true);
  });

  it('words a refusal, an answer over the cap and a missing host by their reason', async () => {
    const answer = (response: () => Response | Error) =>
      makeHelperWeb({
        fetch: () => {
          const next = response();
          return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
        },
      });
    await expect(
      answer(() => new Response('', { status: 429 })).openModelDb(),
    ).rejects.toMatchObject({
      details: { reason: 'rate-limited' },
    });
    await expect(
      answer(() => new Response('', { status: 500 })).openModelDb(),
    ).rejects.toMatchObject({
      details: { reason: 'http', status: 500 },
    });
    await expect(answer(() => new Error('ECONNREFUSED')).openModelDb()).rejects.toMatchObject({
      details: { reason: 'offline' },
    });
    await expect(
      answer(() => new Response('{', { status: 200 })).openModelDb(),
    ).rejects.toMatchObject({
      details: { reason: 'format' },
    });
  });
});

describe('the helper pictures', () => {
  const PNG = new Uint8Array([137, 80, 78, 71]);
  const image = () => new Response(PNG, { headers: { 'content-type': 'image/png' } });
  const urlOf = (input: string | URL | Request): string =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

  it('fetches only https addresses on a known picture host, following a redirect that stays on one', async () => {
    const seen: string[] = [];
    const pictures = makeHelperPictures({
      fetch: (input) => {
        const url = urlOf(input);
        seen.push(url);
        return Promise.resolve(
          url === 'https://github.com/user-attachments/assets/x'
            ? new Response(null, {
                status: 302,
                headers: { location: 'https://private-user-images.githubusercontent.com/y.png' },
              })
            : image(),
        );
      },
    });

    expect(await pictures.image('https://github.com/user-attachments/assets/x')).toEqual(PNG);
    expect(seen).toEqual([
      'https://github.com/user-attachments/assets/x',
      'https://private-user-images.githubusercontent.com/y.png',
    ]);
    expect(pictures.accepts('http://i.imgur.com/a.png')).toBe(false);
    expect(pictures.accepts('https://huggingface.co/a.png')).toBe(false);
    await expect(pictures.image('https://evil.test/a.png')).rejects.toMatchObject({
      details: { reason: 'format' },
    });
    expect(seen).toHaveLength(2);
  });

  it('refuses a redirect to a foreign host and an answer that is not an image', async () => {
    const pictures = makeHelperPictures({
      fetch: (input) =>
        Promise.resolve(
          urlOf(input).includes('/page')
            ? new Response('<html>', { headers: { 'content-type': 'text/html' } })
            : new Response(null, { status: 302, headers: { location: 'https://evil.test/a.png' } }),
        ),
    });

    await expect(pictures.image('https://imgsli.com/i/a.jpg')).rejects.toMatchObject({
      details: { reason: 'format' },
    });
    await expect(pictures.image('https://imgsli.com/page')).rejects.toMatchObject({
      details: { reason: 'format' },
    });
  });
});
