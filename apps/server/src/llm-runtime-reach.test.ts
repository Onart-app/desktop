import { createServer } from 'node:http';

import { describe, expect, it } from 'vitest';

import { externalAnswers } from './llm-runtime.ts';

import type { AddressInfo } from 'node:net';

const settings = (port: number) => ({
  baseUrl: `http://127.0.0.1:${String(port)}/v1`,
  temperature: 0.7,
  timeoutMs: 60_000,
});

/** Starts a server on port 0 with `handler`, runs `body` with its port, then closes it. */
const withServer = async (
  handler: Parameters<typeof createServer>[1],
  body: (port: number) => Promise<void>,
): Promise<void> => {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await body((server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
};

describe('externalAnswers', () => {
  it('counts any HTTP answer as there, a refusal too', async () => {
    await withServer(
      (_request, response) => {
        response.writeHead(404).end();
      },
      async (port) => {
        expect(await externalAnswers(settings(port))).toBe(true);
      },
    );
  });

  it('says no only when nothing listens: a refused connection', async () => {
    let port = 0;
    await withServer(
      () => undefined,
      (open) => {
        port = open;
        return Promise.resolve();
      },
    );
    expect(await externalAnswers(settings(port))).toBe(false);
  });

  it('keeps the room for a server that is waking up: no answer within the look is not "gone"', async () => {
    await withServer(
      () => undefined, // accepts and never answers
      async (port) => {
        expect(await externalAnswers(settings(port))).toBe(true);
      },
    );
  });
});
