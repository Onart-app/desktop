import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  AGENT_HEADER,
  CALL_HEADER,
  CLIENT_HEADER,
  CONFIRMED_HEADER,
  CONFIRMED_VALUE,
  DEFAULT_SERVER_PORT,
  RPC_PREFIX,
  rpcLinkFetch,
  parseStudioRecord,
} from '@onart/contracts';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';

import type { CallIdentity } from './call-identity.ts';
import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

/** The studio's address when `ONART_URL` is unset. */
const DEFAULT_STUDIO_URL = `http://127.0.0.1:${String(DEFAULT_SERVER_PORT)}`;
/** The `CLIENT_HEADER` value of `onart` itself: which client is calling, for the server's logs. */
const CLIENT_NAME = 'cli';

/** The typed oRPC client of the whole studio API. */
export type StudioClient = ContractRouterClient<ApiContract>;

/**
 * The port the launcher recorded in `<dataDir>/run/studio.pid`; undefined when the file is
 * missing or unreadable (the launcher then trusts only what answers `/health`).
 */
export async function recordedPort(dataDir: string): Promise<number | undefined> {
  try {
    const text = await readFile(join(dataDir, 'run', 'studio.pid'), 'utf8');
    return parseStudioRecord(text)?.port;
  } catch {
    return undefined;
  }
}

/**
 * The studio base URL: `ONART_URL` when set (mirrored networking, a test server), else `port`
 * (the `--port` option) on 127.0.0.1, else the port the launcher recorded in
 * `<dataDir>/run/studio.pid`, else `http://127.0.0.1:<DEFAULT_SERVER_PORT>`.
 * Undefined when `ONART_URL` is not an http(s) URL.
 */
export async function locateStudio(
  env: Readonly<Record<string, string | undefined>>,
  dataDir?: string,
  port?: number,
): Promise<string | undefined> {
  const raw = env.ONART_URL?.trim();
  if (raw === undefined || raw === '') {
    if (port !== undefined) return `http://127.0.0.1:${String(port)}`;
    const recorded = dataDir === undefined ? undefined : await recordedPort(dataDir);
    return recorded === undefined ? DEFAULT_STUDIO_URL : `http://127.0.0.1:${String(recorded)}`;
  }
  if (!URL.canParse(raw)) {
    return undefined;
  }
  const url = new URL(raw);
  return url.protocol === 'http:' || url.protocol === 'https:'
    ? url.href.replace(/\/+$/, '')
    : undefined;
}

/**
 * A typed client for the studio at `baseUrl` (no trailing slash). Every call sends the
 * `CLIENT_HEADER` (`x-onart-client`: `client`, default `cli`; `onart mcp` passes `mcp`); callers bound each call with an `AbortSignal` (a timeout).
 * With an `identity` every call also sends `AGENT_HEADER` and `CALL_HEADER`, so the studio's call log counts them as one agent call.
 * With `confirmed` every call also carries the user's word (`CONFIRMED_HEADER`: `--yes`), which an act with no way back needs.
 */
export function createStudioClient(
  baseUrl: string,
  client: string = CLIENT_NAME,
  identity?: CallIdentity,
  confirmed = false,
): StudioClient {
  const link = new RPCLink({
    url: `${baseUrl}${RPC_PREFIX}`,
    fetch: rpcLinkFetch,
    headers: {
      [CLIENT_HEADER]: client,
      ...(identity?.agent !== undefined && { [AGENT_HEADER]: identity.agent }),
      ...(identity !== undefined && { [CALL_HEADER]: identity.call }),
      ...(confirmed && { [CONFIRMED_HEADER]: CONFIRMED_VALUE }),
    },
  });
  return createORPCClient<StudioClient>(link);
}
