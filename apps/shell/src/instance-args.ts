/**
 * The command line of the agent API and of an app instance: `--agent-port`,
 * `--instance <name>`, `--scale`, `--size WxH`, `--browser` and `--idle-min`. Pure; `args.ts` calls it.

 * The agent API's ports are 9260 + slot: slot 0 is the user's own window (look routes only), slots
 * 1-9 are instances. So `--agent-port` is 9260 without `--instance` and 9261-9269 with it; an instance
 * is attach-only and needs its studio's `--port` and its own `--data-dir`. `--scale`, `--size`,
 * `--browser` and `--idle-min` only make sense for an instance and are refused without one.
 */
import { isAbsolute, join, relative } from 'node:path';

import {
  DEFAULT_ENGINE_PORT,
  DEFAULT_SERVER_PORT,
  isReservedPort,
  LEAD_LLM_PORT,
  RESERVED_PORTS,
} from '@onart/contracts/light';

/** The agent API's port of slot 0, the user's own window. */
export const AGENT_PORT_BASE = 9260;

/** The last slot (an instance): the agent API listens on `AGENT_PORT_BASE + slot`. */
const MAX_SLOT = 9;

/** The size an instance's window gets without `--size`. */
const DEFAULT_SIZE = { width: 1440, height: 900 } as const;

/** The idle quit's default, in minutes, without `--idle-min`. */
const DEFAULT_IDLE_MIN = 30;

/** An app instance: what `--instance` and its companions say. */
export interface InstanceArgs {
  /** `[a-z0-9-]`, at most 32 characters; the broker's name for the instance. */
  readonly name: string;
  /** The device scale factor (`--scale`, default 1, so shots measure in CSS pixels). */
  readonly scale: number;
  /** The content width in CSS pixels (`--size`, default 1440). */
  readonly width: number;
  /** The content height in CSS pixels (`--size`, default 900). */
  readonly height: number;
  /** True: the window gets no preload, so the SPA runs its browser path (`--browser`). */
  readonly browser: boolean;
  /** The idle quit: minutes without an API request before the instance leaves (`--idle-min`, default 30). */
  readonly idleMin: number;
}

/** The agent flags as parsed: the API's port and, for an instance, the instance. */
export interface AgentArgs {
  /** `--agent-port`; undefined without the flag. */
  readonly agentPort: number | undefined;
  /** Set exactly when `--instance` was given. */
  readonly instance: InstanceArgs | undefined;
}

/** Why the agent flags are refused. */
export interface AgentArgsProblem {
  readonly error: string;
}

/** A value read from a flag, or why the flag is refused. */
type Read<T> = { readonly value: T } | AgentArgsProblem;

/** The parsed flag values, as `parseArgs` hands them over. */
export type FlagValues = Readonly<
  Record<string, string | boolean | (string | boolean)[] | undefined>
>;

/** The options `parseArgs` is given for these flags. */
export const AGENT_OPTIONS = {
  instance: { type: 'string' },
  'agent-port': { type: 'string' },
  scale: { type: 'string' },
  size: { type: 'string' },
  browser: { type: 'boolean' },
  'idle-min': { type: 'string' },
} as const;

/** The flags that only an instance understands. */
const INSTANCE_ONLY = ['scale', 'size', 'browser', 'idle-min'] as const;

const SCALE_RANGE = { min: 0.5, max: 3 } as const;
const WIDTH_RANGE = { min: 200, max: 7680 } as const;
const HEIGHT_RANGE = { min: 200, max: 4320 } as const;
const IDLE_RANGE = { min: 1, max: 1440 } as const;

/** A flag value as the refusals print it: the text, or «no value» for a bare flag. */
export const shown = (raw: unknown): string => (typeof raw === 'string' ? raw : 'no value');

const isText = (value: unknown): value is string => typeof value === 'string';

const inRange = (value: number, range: { readonly min: number; readonly max: number }): boolean =>
  value >= range.min && value <= range.max;

const refuse = (error: string): AgentArgsProblem => ({ error });

const isRefusal = <T>(read: Read<T>): read is AgentArgsProblem => 'error' in read;

/** The first flag only an instance understands that `values` carries, or undefined. */
const strayInstanceFlag = (values: FlagValues): string | undefined =>
  INSTANCE_ONLY.find((flag) => values[flag] !== undefined);

/** The scale in `raw` (absent: 1). */
const readScale = (raw: unknown): Read<number> => {
  if (raw === undefined) return { value: 1 };
  const scale = isText(raw) && /^\d(\.\d{1,2})?$/.test(raw) ? Number(raw) : 0;
  return inRange(scale, SCALE_RANGE)
    ? { value: scale }
    : refuse(`--scale must be a number from 0.5 to 3, got ${shown(raw)}`);
};

/** The `WxH` in `raw` (absent: the default). */
const readSize = (raw: unknown): Read<{ width: number; height: number }> => {
  if (raw === undefined) return { value: { ...DEFAULT_SIZE } };
  const match = isText(raw) ? /^(\d{3,4})x(\d{3,4})$/.exec(raw) : null;
  const width = Number(match?.[1] ?? 0);
  const height = Number(match?.[2] ?? 0);
  return inRange(width, WIDTH_RANGE) && inRange(height, HEIGHT_RANGE)
    ? { value: { width, height } }
    : refuse(`--size must be WxH in pixels (200x200 to 7680x4320), got ${shown(raw)}`);
};

/** The idle minutes in `raw` (absent: the default). */
const readIdleMin = (raw: unknown): Read<number> => {
  if (raw === undefined) return { value: DEFAULT_IDLE_MIN };
  const minutes = isText(raw) && /^\d{1,4}$/.test(raw) ? Number(raw) : 0;
  return inRange(minutes, IDLE_RANGE)
    ? { value: minutes }
    : refuse(`--idle-min must be a whole number of minutes from 1 to 1440, got ${shown(raw)}`);
};

/** The agent port in `raw` for the slot range `range`. */
const readAgentPort = (
  raw: unknown,
  range: { readonly min: number; readonly max: number },
): Read<number> => {
  const port = isText(raw) && /^\d{4,5}$/.test(raw) ? Number(raw) : 0;
  const allowed =
    range.min === range.max ? String(range.min) : `${String(range.min)} to ${String(range.max)}`;
  return inRange(port, range)
    ? { value: port }
    : refuse(`--agent-port must be ${allowed} here, got ${shown(raw)}`);
};

/** The instance's name in `raw`. */
const readName = (raw: unknown): Read<string> =>
  isText(raw) && /^[a-z0-9][a-z0-9-]{0,31}$/.test(raw)
    ? { value: raw }
    : refuse(
        `--instance must be a name of lowercase letters, digits and dashes, got ${shown(raw)}`,
      );

/** The first refusal among `reads`, or undefined when every one holds a value. */
const firstRefusal = (...reads: readonly Read<unknown>[]): AgentArgsProblem | undefined =>
  reads.find(isRefusal);

/** The value of a read that `firstRefusal` has passed. */
const unwrap = <T>(read: Read<T>): T => {
  if (isRefusal(read)) throw new Error(read.error);
  return read.value;
};

/** The ports of the user's own studio, engine and local LLM (llama-server, {@link LEAD_LLM_PORT}): an instance never names one. */
const LEADS_PORTS: ReadonlySet<number> = new Set([
  DEFAULT_SERVER_PORT,
  DEFAULT_ENGINE_PORT,
  LEAD_LLM_PORT,
]);

/** A studio port an instance may attach to: not the user's and not {@link RESERVED_PORTS} (the Figma plugin range). */
const portProblem = (port: unknown): AgentArgsProblem | undefined => {
  const value = isText(port) && /^\d{1,5}$/.test(port) ? Number(port) : 0;
  return LEADS_PORTS.has(value) || isReservedPort(value)
    ? refuse(
        `--port ${String(value)} is a port of the user's studio, engine or LLM, or reserved (${String(RESERVED_PORTS.from)}-${String(RESERVED_PORTS.to)}): an instance attaches to its own studio`,
      )
    : undefined;
};

/** True when `dir` is `<repo>/data` or lies inside it (the user's data); `relative` compares without case, like Windows. */
const isLeadsData = (dir: string, repo: string): boolean => {
  const inside = relative(join(repo, 'data'), dir);
  return inside === '' || (!inside.startsWith('..') && !isAbsolute(inside));
};

/** The refusal for an instance aimed at the user's studio or data, or undefined. */
const leadsProblem = (
  plain: { readonly dataDir: string | undefined; readonly port: unknown },
  repo: string | undefined,
): AgentArgsProblem | undefined => {
  const port = portProblem(plain.port);
  if (port !== undefined) return port;
  return repo !== undefined && plain.dataDir !== undefined && isLeadsData(plain.dataDir, repo)
    ? refuse(`--data-dir ${plain.dataDir} is the user's data folder; an instance keeps its own`)
    : undefined;
};

/** What an instance needs from the plain flags: a studio port and its own data dir. */
const missingForInstance = (
  dataDir: string | undefined,
  port: unknown,
): AgentArgsProblem | undefined => {
  if (dataDir === undefined) return refuse('--instance needs --data-dir (its own folder)');
  return port === undefined
    ? refuse('--instance needs --port (the studio it attaches to)')
    : undefined;
};

/** The instance in `values` (`--instance` is given), or why it is refused. */
const readInstance = (
  values: FlagValues,
  plain: { readonly dataDir: string | undefined; readonly port: unknown },
  repo: string | undefined,
): AgentArgs | AgentArgsProblem => {
  const missing = missingForInstance(plain.dataDir, plain.port) ?? leadsProblem(plain, repo);
  if (missing !== undefined) return missing;
  if (values['agent-port'] === undefined) return refuse('--instance needs --agent-port');
  const name = readName(values.instance);
  const agentPort = readAgentPort(values['agent-port'], {
    min: AGENT_PORT_BASE + 1,
    max: AGENT_PORT_BASE + MAX_SLOT,
  });
  const scale = readScale(values.scale);
  const size = readSize(values.size);
  const idleMin = readIdleMin(values['idle-min']);
  const bad = firstRefusal(name, agentPort, scale, size, idleMin);
  if (bad !== undefined) return bad;
  return {
    agentPort: unwrap(agentPort),
    instance: {
      name: unwrap(name),
      scale: unwrap(scale),
      ...unwrap(size),
      browser: values.browser === true,
      idleMin: unwrap(idleMin),
    },
  };
};

/**
 * Reads the agent flags of `values`. `plain` carries the resolved `--data-dir` and the raw `--port`: an
 * instance needs both, and may name neither the user's studio ports nor `<repo>/data` (`repo` is the
 * repo root of the dev shell; undefined: no repo to compare with). Without `--instance`, `--agent-port`
 * is the user's window (9260) and the instance-only flags are refused.
 */
export const readAgentArgs = (
  values: FlagValues,
  plain: { readonly dataDir: string | undefined; readonly port: unknown },
  repo?: string,
): AgentArgs | AgentArgsProblem => {
  if (values.instance !== undefined) return readInstance(values, plain, repo);
  const stray = strayInstanceFlag(values);
  if (stray !== undefined) return refuse(`--${stray} needs --instance`);
  if (values['agent-port'] === undefined) return { agentPort: undefined, instance: undefined };
  const agentPort = readAgentPort(values['agent-port'], {
    min: AGENT_PORT_BASE,
    max: AGENT_PORT_BASE,
  });
  return isRefusal(agentPort) ? agentPort : { agentPort: agentPort.value, instance: undefined };
};
