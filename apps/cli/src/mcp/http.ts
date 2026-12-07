import { createServer } from 'node:http';

import { AGENT_HEADER, MCP_HTTP_PATH, cleanAgentName } from '@onart/contracts';
import { createMcpHandler } from '@modelcontextprotocol/server';

import { ONART_TOOLS, TOOLS, buildServer } from './server.ts';

import type { ServerSettings } from './server.ts';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

/** The loopback address the MCP server listens on, whatever `network.lan` says. */
const BIND_HOST = '127.0.0.1';
/** The largest POST body read (the SDK's own bound, 4 MiB). */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** What {@link startMcpHttp} is given. */
export interface HttpOptions {
  /** The port to listen on; 0 picks a free one (tests). */
  readonly port: number;
  /** What every tool call works with; no `gate`: the studio ends this process when the switch goes off. */
  readonly settings: ServerSettings;
  /** One human line (listening, an error of the SDK). */
  readonly log: (line: string) => void;
}

/** A running `onart mcp --http`. */
export interface RunningHttp {
  /** The port really bound. */
  readonly port: number;
  /** Stops listening, drops open connections and ends in-flight calls (never the jobs they started). */
  readonly close: () => Promise<void>;
}

/** A refusal in JSON-RPC's error shape, so an MCP client prints something readable. */
function refuse(response: ServerResponse, status: number, message: string): void {
  const body = JSON.stringify({ jsonrpc: '2.0', error: { code: -32_000, message }, id: null });
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(body);
}

/** A POST body longer than the bound: answered 413. */
class BodyTooLarge extends Error {}

/** The whole body of a request. @throws {BodyTooLarge} when it is longer than the bound. */
async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const piece = chunk as Buffer;
    size += piece.length;
    if (size > MAX_BODY_BYTES) {
      throw new BodyTooLarge('Payload too large');
    }
    chunks.push(piece);
  }
  return Buffer.concat(chunks);
}

/** The headers of a Node request as a web `Headers` (a repeated header is joined). */
function headersOf(request: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) {
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
  }
  return headers;
}

/** Copies a web `Response` to the Node response, streaming its body (an SSE answer carries progress). */
async function send(web: Response, response: ServerResponse): Promise<void> {
  response.writeHead(web.status, Object.fromEntries(web.headers));
  if (web.body === null) {
    response.end();
    return;
  }
  for await (const chunk of web.body) {
    response.write(chunk);
  }
  response.end();
}

/** What a request is refused for before the SDK sees it, or `undefined` when it may go on. */
function refusalOf(
  request: IncomingMessage,
  allowedHosts: ReadonlySet<string>,
): { status: number; message: string } | undefined {
  if (!allowedHosts.has((request.headers.host ?? '').toLowerCase())) {
    return { status: 403, message: 'Forbidden: the Host header is not this server' };
  }
  if (request.headers.origin !== undefined) {
    return {
      status: 403,
      message: 'Forbidden: browser requests (an Origin header) are not served',
    };
  }
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  return pathname === MCP_HTTP_PATH
    ? undefined
    : { status: 404, message: `Not found: the MCP endpoint is ${MCP_HTTP_PATH}` };
}

/** The request's abort signal: fires when the client goes away before the answer has ended. */
function abortWhenGone(response: ServerResponse): AbortSignal {
  const gone = new AbortController();
  response.once('close', () => {
    if (!response.writableEnded) {
      gone.abort();
    }
  });
  return gone.signal;
}

/** True for a method that sends a body. */
const carriesBody = (method: string): boolean => method !== 'GET' && method !== 'HEAD';

/**
 * The request as the SDK's web handler takes it, aborted when the client goes away before the answer ends.
 * @throws {BodyTooLarge} for a body over the bound.
 */
async function webRequestOf(request: IncomingMessage, response: ServerResponse): Promise<Request> {
  const method = request.method ?? 'GET';
  const body = carriesBody(method) ? await readBody(request) : undefined;
  return new Request(new URL(request.url ?? '/', `http://${BIND_HOST}`), {
    method,
    headers: headersOf(request),
    signal: abortWhenGone(response),
    ...(body !== undefined && { body: new Uint8Array(body) }),
  });
}

/** Binds `server` to loopback; rejects with the `listen` error. */
const listen = (server: Server, port: number): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, BIND_HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });

/**
 * `onart mcp --http`: the tools of `TOOLS` over Streamable HTTP at `MCP_HTTP_PATH` on 127.0.0.1 only, **stateless** (each
 * request is served by a fresh server; no session, nothing to resume). Refused before the SDK sees the request: a `Host` other than
 * `127.0.0.1:<port>` or `localhost:<port>` (DNS rebinding) and any `Origin` (a browser page; MCP clients send none).
 * The calling agent's name is the `x-onart-agent` header of its copied config, else its `clientInfo.name` (only a 2026-07-28
 * request carries one each time), else the default author.
 * @returns once listening.
 * @throws the `listen` error (`EADDRINUSE` when the port is taken).
 */
export async function startMcpHttp(options: HttpOptions): Promise<RunningHttp> {
  const { settings, log } = options;
  const handler = createMcpHandler(
    (context) =>
      buildServer(settings, settings.allTools === true ? TOOLS : ONART_TOOLS, {
        agent: cleanAgentName(context.requestInfo?.headers.get(AGENT_HEADER) ?? undefined),
      }),
    {
      onerror: (error) => {
        log(`onart mcp: ${error.message}`);
      },
    },
  );
  let allowedHosts: ReadonlySet<string> = new Set();

  const serve = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const refused = refusalOf(request, allowedHosts);
    if (refused !== undefined) {
      refuse(response, refused.status, refused.message);
      return;
    }
    await send(await handler.fetch(await webRequestOf(request, response)), response);
  };
  const server = createServer((request, response) => {
    serve(request, response).catch((error: unknown) => {
      if (error instanceof BodyTooLarge) {
        refuse(response, 413, error.message);
        return;
      }
      log(`onart mcp: ${error instanceof Error ? error.message : String(error)}`);
      if (response.headersSent) {
        response.destroy();
      } else {
        refuse(response, 500, 'Internal error');
      }
    });
  });
  await listen(server, options.port);
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : options.port;
  allowedHosts = new Set([`127.0.0.1:${String(port)}`, `localhost:${String(port)}`]);
  server.on('error', (error) => {
    log(`onart mcp: ${error.message}`);
  });
  return {
    port,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await handler.close();
    },
  };
}
