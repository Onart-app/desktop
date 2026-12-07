/**
 * The world's command line: `main.ts --scene <name> --web <dist> --data <dir> [--port n] [--engine-port n]
 * [--stub-step-ms n] [--follow-grace-sec n]`. Every refusal is a plain message (exit 2). Two things are refused outright
 * because they are the user's: his studio, engine and LLM ports, the Figma-plugin range, and his `data/` folder.
 */
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';

import {
  DEFAULT_ENGINE_PORT,
  DEFAULT_SERVER_PORT,
  isLlmPort,
  isReservedPort,
  LEAD_LLM_PORT,
  LLM_PORT_RANGE,
  RESERVED_PORTS,
} from '@onart/contracts';

import { defaultStubStepMs, isScene, SCENES } from './scenes.ts';

import type { Scene } from './scenes.ts';

/** What `main.ts` runs with, after the flags passed every check. */
export interface WorldRunOptions {
  readonly scene: Scene;
  /** Absolute. */
  readonly webDist: string;
  /** Absolute. */
  readonly dataDir: string;
  /** 0: the OS picks. */
  readonly port: number;
  readonly enginePort: number | undefined;
  readonly stubStepMs: number;
  /** The grid the stub draws in (its manifest's `multipleOf`), to measure the crop of an off-grid frame with no GPU; unset: the stub's own 8. */
  readonly stubGrid?: number | undefined;
  /** Exit when no shell was named to follow within this many seconds; unset: wait for ever. */
  readonly followGraceSec: number | undefined;
}

const USAGE =
  'usage: main.ts --scene empty|models|loras|params|gallery|llm|agent|diffusion|memory|clean-pc|catalog-only|cloud|sealed --web <SPA dist dir> --data <data dir> ' +
  '[--port n] [--engine-port n] [--stub-step-ms n] [--stub-grid n] [--follow-grace-sec n]';

/** A usage error: the message goes to stderr, the exit code is 2. */
export class WorldUsageError extends Error {}

const fail = (message: string): never => {
  throw new WorldUsageError(`${message}\n${USAGE}`);
};

/** A whole number in `min..max` from a flag, else a usage error naming the flag. */
const whole = (
  flag: string,
  text: string | undefined,
  min: number,
  max: number,
): number | undefined => {
  if (text === undefined) {
    return undefined;
  }
  const value = text.trim() === '' ? Number.NaN : Number(text);
  return Number.isInteger(value) && value >= min && value <= max
    ? value
    : fail(`--${flag} must be a whole number from ${String(min)} to ${String(max)}`);
};

/** The stub's largest side, which a grid of its must divide (a manifest holds `maxSide` to a multiple of `multipleOf`). */
const STUB_MAX_SIDE = 2048;

/** `--stub-grid`: a whole number of px dividing {@link STUB_MAX_SIDE}, or a usage error. */
const stubGridOf = (text: string | undefined): number | undefined => {
  const grid = whole('stub-grid', text, 1, STUB_MAX_SIDE);
  return grid === undefined || STUB_MAX_SIDE % grid === 0
    ? grid
    : fail(`--stub-grid must divide ${String(STUB_MAX_SIDE)}, the stub's largest side`);
};

/** A port the world may bind or name: not the user's (server, engine, LLM), not {@link RESERVED_PORTS} and not {@link LLM_PORT_RANGE}. */
const checkedPort = (flag: string, text: string | undefined): number | undefined => {
  const port = whole(flag, text, 0, 65_535);
  if (port === undefined || port === 0) {
    return port;
  }
  if (
    isReservedPort(port) ||
    isLlmPort(port) ||
    [DEFAULT_SERVER_PORT, DEFAULT_ENGINE_PORT, LEAD_LLM_PORT].includes(port)
  ) {
    return fail(
      `--${flag} ${String(port)} is a port of the user's studio, engine or LLM, the studio's llama-server range (${String(LLM_PORT_RANGE.from)}-${String(LLM_PORT_RANGE.to)}) or reserved (${String(RESERVED_PORTS.from)}-${String(RESERVED_PORTS.to)})`,
    );
  }
  return port;
};

/** True when `dir` is `<repo>/data` or lies inside it (the user's data). */
const isLeadsData = (dir: string, repo: string): boolean => {
  const data = join(repo, 'data').toLowerCase();
  const mine = dir.toLowerCase();
  return mine === data || mine.startsWith(`${data}${sep}`);
};

/** Parses and checks the flags; `repo` is the repo root (to refuse its `data/`). */
export const parseWorldArgs = (argv: readonly string[], repo: string): WorldRunOptions => {
  let values: Record<string, string | undefined>;
  try {
    values = parseArgs({
      args: [...argv],
      options: {
        scene: { type: 'string' },
        web: { type: 'string' },
        data: { type: 'string' },
        port: { type: 'string' },
        'engine-port': { type: 'string' },
        'stub-step-ms': { type: 'string' },
        'stub-grid': { type: 'string' },
        'follow-grace-sec': { type: 'string' },
      },
      strict: true,
    }).values;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  const scene = values.scene;
  if (!isScene(scene)) {
    return fail(`--scene must be one of ${SCENES.join(', ')}`);
  }
  if (values.web === undefined || !existsSync(join(values.web, 'index.html'))) {
    return fail('--web must be a built SPA folder (with index.html)');
  }
  if (values.data === undefined) {
    return fail('--data <data dir> is required');
  }
  const dataDir = resolve(values.data);
  if (isLeadsData(dataDir, resolve(repo))) {
    return fail(`--data ${dataDir} is the user's data folder; a world keeps its own`);
  }
  const port = checkedPort('port', values.port) ?? 0;
  const enginePort = checkedPort('engine-port', values['engine-port']);
  if (port !== 0 && port === enginePort) {
    return fail('--port and --engine-port cannot be the same');
  }
  return {
    scene,
    webDist: resolve(values.web),
    dataDir,
    port,
    enginePort,
    stubStepMs:
      whole('stub-step-ms', values['stub-step-ms'], 0, 60_000) ?? defaultStubStepMs(scene),
    stubGrid: stubGridOf(values['stub-grid']),
    followGraceSec: whole('follow-grace-sec', values['follow-grace-sec'], 1, 86_400),
  };
};
