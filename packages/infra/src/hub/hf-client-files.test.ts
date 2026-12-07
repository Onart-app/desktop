import { describe, expect, it } from 'vitest';

import { failureOf, serve, SHA } from './fake-hf.ts';
import { makeHfClient } from './hf-client.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';

describe('readme', () => {
  it('reads the README of a commit, answers a missing one as null, and caps it at 256 KB', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      if (request.url?.startsWith('/alice/none/') === true) {
        response.writeHead(404).end();
      } else if (request.url?.startsWith('/alice/big/') === true) {
        response.writeHead(200, { 'content-type': 'text/markdown' }).end('x'.repeat(300 * 1024));
      } else {
        response.writeHead(200, { 'content-type': 'text/markdown' }).end('# Ink\nUse inkwash.');
      }
    });
    const client = makeHfClient({ baseUrl });

    expect(await client.readme('alice/ink', SHA)).toBe('# Ink\nUse inkwash.');
    expect(seen[0]?.url).toBe(`/alice/ink/resolve/${SHA}/README.md`);
    expect(await client.readme('alice/none', SHA)).toBeNull();
    expect((await client.readme('alice/big', SHA))?.length).toBe(256 * 1024);
  });

  it('answers a gated README as gated', async () => {
    const { baseUrl } = await serve((_request, response) => {
      response.writeHead(401).end();
    });

    const error = await failureOf(makeHfClient({ baseUrl }).readme('alice/ink', SHA));

    expect(error.details?.reason).toBe('gated');
  });
});

/** The bytes of a safetensors file: the length prefix, the JSON header, and some data. */
const safetensors = (header: unknown, data = 'DATA'): Buffer => {
  const json = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(json.length));
  return Buffer.concat([length, json, Buffer.from(data)]);
};

/** Serves `file` honouring `Range` the way a CDN does (206 with the slice). */
const serveRange = (file: Buffer, request: IncomingMessage, response: ServerResponse): void => {
  const match = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? '');
  if (match === null) {
    response.writeHead(200).end(file);
    return;
  }
  const start = Number(match[1]);
  const end = Math.min(Number(match[2]), file.length - 1);
  response.writeHead(206, {
    'content-range': `bytes ${String(start)}-${String(end)}/${String(file.length)}`,
  });
  response.end(file.subarray(start, end + 1));
};

describe('header', () => {
  const HEADER = {
    __metadata__: { trigger_word: 'ink' },
    'transformer_blocks.0.attn.to_q.lora_A.weight': {
      dtype: 'F32',
      shape: [32, 4096],
      data_offsets: [0, 4],
    },
  };

  it('reads the header with two Range requests', async () => {
    const file = safetensors(HEADER);
    const { baseUrl, seen } = await serve((request, response) => {
      serveRange(file, request, response);
    });

    const header = await makeHfClient({ baseUrl }).header(
      'alice/ink',
      SHA,
      'sub dir/ink.safetensors',
    );

    expect(header).toEqual(HEADER);
    expect(seen.map((item) => [item.url, item.headers.range])).toEqual([
      [`/alice/ink/resolve/${SHA}/sub%20dir/ink.safetensors`, 'bytes=0-7'],
      [
        `/alice/ink/resolve/${SHA}/sub%20dir/ink.safetensors`,
        `bytes=8-${String(7 + file.length - 8 - 4)}`,
      ],
    ]);
  });

  it('follows a 307 to the CDN on the same origin and keeps the Range', async () => {
    const file = safetensors(HEADER);
    const { baseUrl, seen } = await serve((request, response) => {
      if (request.url?.startsWith('/cdn/') === true) {
        serveRange(file, request, response);
      } else {
        response.writeHead(307, { location: '/cdn/blob' }).end();
      }
    });

    expect(await makeHfClient({ baseUrl }).header('alice/ink', SHA, 'ink.safetensors')).toEqual(
      HEADER,
    );

    expect(seen.map((item) => item.url)).toEqual([
      `/alice/ink/resolve/${SHA}/ink.safetensors`,
      '/cdn/blob',
      `/alice/ink/resolve/${SHA}/ink.safetensors`,
      '/cdn/blob',
    ]);
    expect(seen[1]?.headers.range).toBe('bytes=0-7');
  });

  it('copes with a server that answers 200 and sends the whole file', async () => {
    const file = safetensors(HEADER, 'X'.repeat(2_000_000));
    const { baseUrl } = await serve((_request, response) => {
      response.writeHead(200).end(file);
    });

    expect(await makeHfClient({ baseUrl }).header('alice/ink', SHA, 'ink.safetensors')).toEqual(
      HEADER,
    );
  });

  it('refuses a header over 8 MiB as too-large, an empty or short file as format', async () => {
    let file = Buffer.alloc(8);
    file.writeBigUInt64LE(BigInt(8 * 1024 * 1024 + 1));
    const { baseUrl } = await serve((request, response) => {
      serveRange(file, request, response);
    });
    const client = makeHfClient({ baseUrl });
    const read = (): Promise<unknown> => client.header('alice/ink', SHA, 'a.safetensors');

    expect((await failureOf(read())).details?.reason).toBe('too-large');
    file = Buffer.alloc(8);
    expect((await failureOf(read())).details?.reason).toBe('format');
    file = Buffer.from('abc');
    expect((await failureOf(read())).details?.reason).toBe('format');
  });

  it('refuses a header that is not a JSON object, and a file that ends inside it', async () => {
    let file = safetensors([1, 2]);
    const { baseUrl } = await serve((request, response) => {
      serveRange(file, request, response);
    });
    const client = makeHfClient({ baseUrl });
    const read = (): Promise<unknown> => client.header('alice/ink', SHA, 'a.safetensors');

    expect((await failureOf(read())).details?.reason).toBe('format');
    file = safetensors(HEADER).subarray(0, 40);
    expect((await failureOf(read())).details?.reason).toBe('format');
  });
});

describe('image', () => {
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

  it('reads a picture that redirects inside Hugging Face', async () => {
    const { baseUrl } = await serve((request, response) => {
      if (request.url === '/a/b/resolve/main/x.png') {
        response.writeHead(302, { location: '/cdn/x' }).end();
      } else {
        response.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      }
    });

    const bytes = await makeHfClient({ baseUrl }).image(`${baseUrl}/a/b/resolve/main/x.png`);

    expect(Buffer.from(bytes)).toEqual(PNG);
  });

  it('refuses a redirect to a foreign host without calling it', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      response.writeHead(302, { location: 'http://evil.invalid/x.png' }).end();
    });

    const error = await failureOf(makeHfClient({ baseUrl }).image(`${baseUrl}/a/b/x.png`));

    expect(error.details).toMatchObject({ reason: 'format', host: 'evil.invalid' });
    expect(seen).toHaveLength(1);
  });

  it('refuses a foreign host asked for directly, a user-info trick, and a redirect loop', async () => {
    const { baseUrl } = await serve((_request, response) => {
      response.writeHead(302, { location: '/again' }).end();
    });
    const client = makeHfClient({ baseUrl });

    expect((await failureOf(client.image('https://example.com/x.png'))).details?.reason).toBe(
      'format',
    );
    expect(
      (await failureOf(client.image('https://huggingface.co@example.com/x.png'))).details?.reason,
    ).toBe('format');
    expect((await failureOf(client.image(`${baseUrl}/loop`))).details?.reason).toBe('format');
  });

  it('refuses what is not an image', async () => {
    const { baseUrl } = await serve((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' }).end('<html>');
    });

    const error = await failureOf(makeHfClient({ baseUrl }).image(`${baseUrl}/x.png`));

    expect(error.details?.reason).toBe('format');
  });

  it('refuses a picture over 30 MB, declared or streamed', async () => {
    let declared = true;
    const { baseUrl } = await serve((_request, response) => {
      if (declared) {
        response.writeHead(200, {
          'content-type': 'image/png',
          'content-length': String(31 * 1024 * 1024),
        });
        response.write(PNG);
        return;
      }
      response.writeHead(200, { 'content-type': 'image/png' });
      const chunk = Buffer.alloc(1024 * 1024);
      for (let sent = 0; sent <= 30; sent += 1) {
        response.write(chunk);
      }
      response.end();
    });
    const client = makeHfClient({ baseUrl });

    expect((await failureOf(client.image(`${baseUrl}/x.png`))).details?.reason).toBe('too-large');
    declared = false;
    expect((await failureOf(client.image(`${baseUrl}/x.png`))).details?.reason).toBe('too-large');
  });
});
