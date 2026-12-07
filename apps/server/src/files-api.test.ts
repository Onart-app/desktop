/**
 * `GET /files/:id` over a real studio on port 0 (`testing/projects-world.ts`, one stub frame): the original with its headers,
 * the 404s, the Host and client-header guards, the encoded copies (`?format=&download=`), the WebP previews (`?w=`) and
 * `frames.reveal`. How a preview is encoded and shared, and what an export carries, are core's tests.
 */
import { readdirSync, readFileSync, statSync, unlinkSync, existsSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';
import { makeFileRevealer } from '@onart/infra';
import { makeSampleImage } from '@onart/infra/testing';
import { describe, expect, it } from 'vitest';

import { generatedFrame } from './testing/generated-frames.ts';
import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';

import type { Client } from './testing/studio-world.ts';

const world = useProjectsWorld();
const launched: [string, readonly string[]][] = [];

/** A studio with one stub frame (a stub PNG is never read from the user's frames) and a revealer that only records. */
const studioWithFrame = async () => {
  launched.length = 0;
  const { studio, client } = await world.start(undefined, {
    revealer: makeFileRevealer((command, args) => launched.push([command, args])),
  });
  const project = (await client.projects.list()).find((one) => one.slug === 'sandbox');
  if (project === undefined) {
    throw new Error('no sandbox project');
  }
  const [frame] = await generate(client, project, [1]);
  if (frame === undefined) {
    throw new Error('the stub made no frame');
  }
  return { url: studio.url, port: studio.port, client, frame: generatedFrame(frame) };
};

const bytesOf = async (response: Response): Promise<Buffer> =>
  Buffer.from(await response.arrayBuffer());

/** The status of a raw request: `fetch` cannot set `Host` or drop the client header the way a hostile page would. */
const rawStatus = (
  port: number,
  path: string,
  options: { method?: string; headers?: Record<string, string> } = {},
): Promise<number> =>
  new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: options.headers },
      (res) => {
        res.resume();
        res.on('end', () => {
          resolve(res.statusCode ?? 0);
        });
      },
    );
    req.on('error', reject);
    req.end();
  });

/** The `onart` iTXt chunk's JSON in a PNG, or undefined. */
const onartOf = (png: Buffer): Record<string, unknown> | undefined => {
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    if (png.toString('latin1', offset + 4, offset + 8) === 'iTXt') {
      const data = png.subarray(offset + 8, offset + 8 + length);
      if (data.toString('latin1', 0, 6) === 'onart\0') {
        return JSON.parse(data.subarray(10).toString('utf8')) as Record<string, unknown>;
      }
    }
    offset += 12 + length;
  }
  return undefined;
};

/** Width and height from a WebP's header (`VP8 `, `VP8L` or `VP8X`). */
const webpSize = (bytes: Buffer): { width: number; height: number } | undefined => {
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') {
    return undefined;
  }
  switch (bytes.toString('latin1', 12, 16)) {
    case 'VP8 ':
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    case 'VP8L': {
      const bits = bytes.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    case 'VP8X':
      return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    default:
      return undefined;
  }
};

const FILE_HEADERS = {
  'content-type': 'image/png',
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
  'cache-control': 'private, max-age=31536000, immutable',
};

describe('GET /files/:id', () => {
  it('serves the original with its headers and download name, and answers HEAD with the headers and no body', async () => {
    const { url, frame } = await studioWithFrame();

    const response = await fetch(`${url}/files/${frame.id}`);

    expect(response.status).toBe(200);
    expect(await bytesOf(response)).toEqual(readFileSync(frame.files.image.win));
    expect(
      Object.fromEntries(
        Object.keys(FILE_HEADERS).map((name) => [name, response.headers.get(name)]),
      ),
    ).toEqual(FILE_HEADERS);
    const name = frame.files.image.win.split('\\').pop() ?? '';
    expect(response.headers.get('content-disposition')).toBe(
      `inline; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    );

    const head = await fetch(`${url}/files/${frame.id}`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(Number(head.headers.get('content-length'))).toBe(
      readFileSync(frame.files.image.win).length,
    );
    expect(await head.text()).toBe('');
  });

  it('answers 404 for an unknown id and for a row whose file is gone, and never serves a path from the request', async () => {
    const { url, frame } = await studioWithFrame();

    const unknown = await fetch(`${url}/files/frm_0000000000`);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ code: 'NOT_FOUND' });
    for (const id of ['..%2F..%2Fconfig.json', '%2e%2e%2fconfig.json', 'frm_', 'x']) {
      const response = await fetch(`${url}/files/${id}`);
      expect([400, 404], id).toContain(response.status);
      expect(response.headers.get('content-type')).not.toBe('image/png');
    }
    expect((await fetch(`${url}/files/../config.json`)).status).toBe(404);

    unlinkSync(frame.files.image.win);
    const gone = await fetch(`${url}/files/${frame.id}`);
    expect(gone.status).toBe(404);
    expect(await gone.json()).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('keeps the Host guard, and a POST still needs the client header', async () => {
    const { port, frame } = await studioWithFrame();
    const path = `/files/${frame.id}`;

    expect(await rawStatus(port, path, { headers: { host: 'evil.example' } })).toBe(400);
    expect(await rawStatus(port, path, { method: 'POST' })).toBe(400);
    expect(
      await rawStatus(port, path, { method: 'POST', headers: { [CLIENT_HEADER]: 'test' } }),
    ).toBe(404);
    expect(await rawStatus(port, path)).toBe(200);
  });
});

describe('GET /files/:id?format=&download=', () => {
  it('png: the stored bytes plus the onart chunk, still a valid PNG; the stored file is untouched', async () => {
    const { url, frame } = await studioWithFrame();
    const stored = readFileSync(frame.files.image.win);

    const response = await fetch(`${url}/files/${frame.id}?format=png`);
    const png = await bytesOf(response);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-disposition')).toMatch(/^inline;/u);
    expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(png.length).toBeGreaterThan(stored.length);
    expect(onartOf(png)).toMatchObject({
      frameId: frame.id,
      prompt: frame.prompt,
      seed: frame.seed,
      model: frame.model,
      width: frame.width,
      height: frame.height,
    });
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([frame.width, frame.height]);
    expect(readFileSync(frame.files.image.win).equals(stored)).toBe(true);
  });

  it.each([
    ['jpeg', 'image/jpeg', '.jpg'],
    ['webp', 'image/webp', '.webp'],
  ] as const)(
    '%s: encoded, attachment with the right extension',
    async (format, type, extension) => {
      const { url, frame } = await studioWithFrame();
      const base =
        frame.files.image.win
          .split('\\')
          .pop()
          ?.replace(/\.png$/u, '') ?? '';

      const response = await fetch(`${url}/files/${frame.id}?format=${format}&download=1`);
      const bytes = await bytesOf(response);

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe(type);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('content-length')).toBe(String(bytes.length));
      expect(response.headers.get('content-disposition')).toBe(
        `attachment; filename="${base}${extension}"; filename*=UTF-8''${base}${extension}`,
      );
      expect(
        format === 'jpeg'
          ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
          : bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP',
      ).toBe(true);
    },
  );

  it('download=1 without a format is the stored PNG as an attachment; a bad query is 400, a gone file 404', async () => {
    const { url, frame } = await studioWithFrame();

    const plain = await fetch(`${url}/files/${frame.id}?download=1`);
    expect(plain.headers.get('content-disposition')).toMatch(/^attachment; filename="[^"]+\.png"/u);
    expect((await bytesOf(plain)).equals(readFileSync(frame.files.image.win))).toBe(true);

    for (const query of [
      'format=gif',
      'format=',
      'format=png&format=webp',
      'download=0',
      'download=',
      'w=256&format=png',
      'w=300',
      'w=',
      'w=0',
      'w=x',
    ]) {
      const response = await fetch(`${url}/files/${frame.id}?${query}`);
      expect(response.status, query).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'INVALID_INPUT' });
    }
    expect(existsSync(join(world.dataDir, 'cache', 'thumbs'))).toBe(false);

    unlinkSync(frame.files.image.win);
    for (const query of ['format=png', 'format=jpeg', 'format=webp', 'w=256']) {
      expect((await fetch(`${url}/files/${frame.id}?${query}`)).status, query).toBe(404);
    }
    expect((await fetch(`${url}/files/frm_0000000000?format=png`)).status).toBe(404);
  });
});

describe('GET /files/:id?w=', () => {
  it('serves WebP previews, never upscaled, cached under data/cache/thumbs; the PNG is unchanged', async () => {
    const { url, frame } = await studioWithFrame();
    const png = readFileSync(frame.files.image.win);
    const longSide = Math.max(frame.width, frame.height);

    const small = await fetch(`${url}/files/${frame.id}?w=256`);
    const size = webpSize(await bytesOf(small));

    expect(small.status).toBe(200);
    expect(small.headers.get('content-type')).toBe('image/webp');
    expect(small.headers.get('x-content-type-options')).toBe('nosniff');
    expect(small.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(small.headers.get('content-disposition')).toMatch(/filename="[^"]+\.webp"/);
    expect(Math.max(size?.width ?? 0, size?.height ?? 0)).toBe(Math.min(256, longSide));
    const cached = join(world.dataDir, 'cache', 'thumbs', `${frame.id}_256.webp`);
    expect(readdirSync(join(world.dataDir, 'cache', 'thumbs'))).toEqual([`${frame.id}_256.webp`]);

    // a repeat reads the cache: the file is not written again
    const written = statSync(cached).mtimeMs;
    await bytesOf(await fetch(`${url}/files/${frame.id}?w=256`));
    expect(statSync(cached).mtimeMs).toBe(written);

    const big = await fetch(`${url}/files/${frame.id}?w=1600`);
    expect(webpSize(await bytesOf(big))).toEqual({ width: frame.width, height: frame.height });
    expect((await bytesOf(await fetch(`${url}/files/${frame.id}`))).equals(png)).toBe(true);
  });
});

describe('frames.reveal', () => {
  const smuggled = (client: Client, id: string) =>
    refusalOf(client.frames.reveal({ id, path: 'C:\\Windows' } as never));

  it('opens Explorer on the path from the frame row only, and refuses a path in the request, an unknown frame and a missing file without launching', async () => {
    const { client, frame } = await studioWithFrame();

    const out = await client.frames.reveal({ id: frame.id });

    expect(out.path).toEqual(frame.files.image);
    expect(launched).toHaveLength(1);
    expect(launched[0]?.[0]).toMatch(/explorer\.exe$/u);
    expect(launched[0]?.[1]).toEqual([`/select,${frame.files.image.win}`]);

    launched.length = 0;
    expect((await smuggled(client, frame.id)).code).toBe('INVALID_INPUT');
    expect((await refusalOf(client.frames.reveal({ id: 'frm_0000000000' }))).code).toBe(
      'NOT_FOUND',
    );
    unlinkSync(frame.files.image.win);
    expect((await refusalOf(client.frames.reveal({ id: frame.id }))).code).toBe('NOT_FOUND');
    expect(launched).toEqual([]);
  });
});

describe('GET /assets/:id', () => {
  it('serves a normal project’s uploaded picture to any client, answers 404 for an unknown or missing one and 400 for a malformed id', async () => {
    const { client, url } = await studioWithFrame();
    const sandbox = (await client.projects.list()).find((one) => one.slug === 'sandbox');
    const png = await makeSampleImage({ format: 'png', width: 64, height: 48, seed: 5 });
    const asset = await client.assets.upload({
      projectId: sandbox?.id ?? 'prj_0000000000',
      file: new File([new Uint8Array(png)], 'mask.png', { type: 'image/png' }),
    });

    const served = await fetch(`${url}/assets/${asset.id}`);
    const unknown = await fetch(`${url}/assets/ast_0000000000`);
    const malformed = await fetch(`${url}/assets/not-an-id`);
    unlinkSync(asset.path.win);
    const gone = await fetch(`${url}/assets/${asset.id}`);
    const goneBody = await gone.text();
    const port = Number(new URL(url).port);
    const forged = await rawStatus(port, `/assets/${asset.id}`, {
      headers: { host: 'evil.example' },
    });

    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect((await bytesOf(served)).equals(png)).toBe(true);
    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(400);
    expect(gone.status).toBe(404);
    expect(goneBody).not.toContain(asset.sha256);
    expect(goneBody).not.toContain('\\');
    expect(forged).toBe(400);
  });
});
