/**
 * The look routes that need no protocol call: `GET /health`, `/logs`, `/events`,
 * `/console` and `/metrics`. They read; none changes the page, so the user's instance answers them.
 */
import { CONSOLE_LEVELS, levelRank } from './cdp/console.ts';
import { readMetrics } from './cdp/metrics.ts';
import { join } from 'node:path';

import { badRequest, cdpFail, ok } from './respond.ts';
import { queryInt, queryOneOf, refused } from './params.ts';

import type { Handler } from './runtime.ts';

/** The log files a caller may read, by name; each is a fixed file of the instance's own data dir. */
const LOG_FILES = {
  // Nothing writes it yet: Electron puts no file in <data>/shell/logs, and the shell has no log of its own.
  shell: ['shell', 'logs', 'main.log'],
  studio: ['logs', 'studio.log'],
  console: ['logs', 'server-console.log'],
  engine: ['logs', 'engine.log'],
} as const;

const SOURCES = ['shell', 'studio', 'console', 'engine'] as const;

/** `GET /health`: who this is; the fleet scan reads it. */
export const health: Handler = (_req, { rt }) =>
  ok({
    name: rt.identity.name,
    pid: process.pid,
    slot: rt.identity.slot,
    tier: rt.identity.tier,
    agentPort: rt.agentPort(),
    studioUrl: rt.identity.studioUrl(),
    dataDir: rt.identity.dataDir,
    build: rt.identity.build,
    uptimeSec: Math.round((rt.now() - rt.startedAt) / 1000),
    windowState: rt.window.state().mode,
  });

/** `GET /logs?source=&lines=`: the tail of one fixed log file. */
export const logs: Handler = async (req, { rt }) => {
  const source = queryOneOf(req.query, 'source', SOURCES, 'studio');
  const lines = queryInt(req.query, 'lines', { min: 1, max: 5000, fallback: 200 });
  if (refused(source)) return badRequest(source.error);
  if (refused(lines)) return badRequest(lines.error);
  const file = join(rt.identity.dataDir, ...LOG_FILES[source.value]);
  const text = await rt.readLog(file, lines.value);
  return ok({ source: source.value, file, text });
};

/** `GET /events?since=&wait=`: the shell events after `since`; `wait` seconds (up to 30) for a new one. */
export const events: Handler = async (req, { rt }) => {
  const since = queryInt(req.query, 'since', { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
  const wait = queryInt(req.query, 'wait', { min: 0, max: 30, fallback: 0 });
  if (refused(since)) return badRequest(since.error);
  if (refused(wait)) return badRequest(wait.error);
  const slice = await rt.events.since(since.value, wait.value * 1000);
  return ok({ seq: slice.seq, gap: slice.gap, events: slice.items });
};

/** `GET /console?since=&level=`: the page's console ring, from `level` up. */
export const consoleLog: Handler = async (req, { rt }) => {
  const since = queryInt(req.query, 'since', { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
  const level = queryOneOf(req.query, 'level', CONSOLE_LEVELS, 'debug');
  if (refused(since)) return badRequest(since.error);
  if (refused(level)) return badRequest(level.error);
  const slice = await rt.console.since(since.value);
  const floor = levelRank(level.value);
  const entries = slice.items.filter((entry) => levelRank(entry.level) >= floor);
  return ok({ seq: slice.seq, gap: slice.gap, entries });
};

/** `GET /metrics`: the layout, the focus and the route. */
export const metrics: Handler = async (_req, { rt }) => {
  try {
    return ok(await readMetrics(rt.cdp, rt.window.state(), rt.viewport));
  } catch (error) {
    return cdpFail(error);
  }
};
