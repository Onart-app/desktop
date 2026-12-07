import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  AgentStatusSchema,
  CLIENT_HEADER,
  SPA_CLIENT_NAME,
  StudioEventSchema,
} from '@onart/contracts';

import { makeFakeMcpHost } from './fake-mcp.ts';
import { noGpu } from './no-gpu.ts';
import { clientFor, eventsOf, fakeEngines, worldHolder } from './studio-world.ts';

import type { RunningStudio, StudioApp } from '../create-app.ts';
import type { FakeMcpHost } from './fake-mcp.ts';
import type { McpOverrides } from '../mcp-runtime.ts';
import type { RuntimeLayout } from '../runtime-layout.ts';
import type { Client } from './studio-world.ts';
import type { StudioEvent } from '@onart/contracts';
import type { FakeMcpStep } from '@onart/core/testing';

const holder = worldHolder({ prefix: 'agent-world' });

/** Registers the hooks that make and remove the temp folder and stop the studios; call once per test file. */
export const useAgentWorld = (): void => {
  holder.use();
};

/** A typed client of the studio at `url` that speaks with these headers (`x-onart-client` defaults to `cli`). */
export const clientWith = (url: string, headers: Record<string, string> = {}): Client =>
  clientFor(url, { [CLIENT_HEADER]: 'cli', ...headers });

/** What a test varies about the studio. */
export interface AgentOptions {
  /** The text of `config.json`; none = no file. */
  config?: Record<string, unknown> | undefined;
  /** Answers per start of the fake MCP server, in order (default: every start listens). */
  script?: FakeMcpStep[];
  /** Whether a closed stdin ends the fake process (the real watchdog does); default true. */
  exitOnStdinClose?: boolean;
  /** Pass no `mcp` overrides at all: a studio as `createApp` builds it by default (no launcher). */
  noLaunch?: boolean;
  /** Real overrides in place of the fake machine (the process test: the real launcher over a fake script). */
  realMcp?: McpOverrides;
  /** Runs after the folders are made and before the studio starts: seed `run/mcp.json`, a foreign process… */
  before?: (context: { readonly dataDir: string; readonly mcp: FakeMcpHost }) => void;
  /** The layout the studio runs on (default: the repo's). */
  layout?: RuntimeLayout;
  /** Reuse this data dir (a second studio over the same files); default a new one. */
  dataDir?: string;
}

/** A running test studio over a fake MCP machine. */
export interface AgentHarness {
  readonly app: StudioApp;
  readonly studio: RunningStudio;
  /** A client speaking as an agent of the CLI (`x-onart-client: cli`). */
  readonly client: Client;
  /** A client speaking as the user's SPA (`x-onart-client: web`): what the agents' doors may not do (`settings.set` of `agent`, `agent.retry`). */
  readonly lead: Client;
  readonly dataDir: string;
  /** The fake MCP machine: the processes it started, the PIDs it ended, a foreign listener to add. */
  readonly mcp: FakeMcpHost;
  /** The text of `config.json` as it is now. */
  readonly configText: () => string;
  /** Every stored event of this type so far. */
  readonly events: (type: StudioEvent['type']) => StudioEvent[];
  /** `agent.status`, parsed. */
  readonly status: () => Promise<ReturnType<typeof AgentStatusSchema.parse>>;
}

/** The overrides that put a fake machine under the studio's MCP runtime; sleeps are short so restarts and polls are quick. */
const mcpOverrides = (mcp: FakeMcpHost): McpOverrides => ({
  launcher: mcp.launcher,
  probe: mcp.probe,
  info: mcp.info,
  sleep: (ms) => delay(Math.min(ms, 5)),
});

/**
 * A studio on port 0 in a temp data dir, with the stub engine, no GPU and a fake MCP machine: nothing is spawned, no port is
 * bound for the MCP server, and the user's studio is never touched.
 */
export const startAgent = async (options: AgentOptions = {}): Promise<AgentHarness> => {
  const kit = holder.get();
  const dataDir = options.dataDir ?? join(kit.base(), 'data');
  mkdirSync(dataDir, { recursive: true });
  if (options.config !== undefined) {
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify(options.config));
  }
  const mcp = makeFakeMcpHost({
    ...(options.script === undefined ? {} : { script: options.script }),
    ...(options.exitOnStdinClose === undefined
      ? {}
      : { exitOnStdinClose: options.exitOnStdinClose }),
  });
  options.before?.({ dataDir, mcp });
  const { app, studio } = await kit.start({
    dataDir,
    options: {
      engines: fakeEngines,
      gpu: noGpu,
      missingFiles: () => Promise.resolve([]),
      ...(options.layout === undefined ? {} : { layout: options.layout }),
      ...(options.noLaunch === true ? {} : { mcp: options.realMcp ?? mcpOverrides(mcp) }),
    },
  });
  const client = clientWith(studio.url);
  return {
    app,
    studio,
    client,
    lead: clientWith(studio.url, { [CLIENT_HEADER]: SPA_CLIENT_NAME }),
    dataDir,
    mcp,
    configText: () => readFileSync(join(dataDir, 'config.json'), 'utf8'),
    events: (type) => eventsOf(studio, type).map((event) => StudioEventSchema.parse(event)),
    status: async () => AgentStatusSchema.parse(await client.agent.status()),
  };
};
