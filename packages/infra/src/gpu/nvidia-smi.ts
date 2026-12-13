import { execFile } from 'node:child_process';

import type { GpuProbe } from '@onart/core';
import type { GpuCard, GpuStatus } from '@onart/contracts';

/** Runs `nvidia-smi` with `args` and returns its stdout; rejects when it is missing or fails. */
export type RunNvidiaSmi = (args: readonly string[]) => Promise<string>;

/** The two read-only queries the probe makes. */
const GPU_QUERY = [
  '--query-gpu=name,memory.total,memory.free,utilization.gpu',
  '--format=csv,noheader,nounits',
] as const;
const APPS_QUERY = [
  '--query-compute-apps=pid,process_name,used_memory',
  '--format=csv,noheader,nounits',
] as const;
/** The list asked again, without the memory column, when a driver rejects it. */
const APPS_QUERY_PLAIN = [
  '--query-compute-apps=pid,process_name',
  '--format=csv,noheader,nounits',
] as const;
/** The hardware read's query: every card with its driver and compute capability (the field a driver before R510 lacks). */
const CARDS_QUERY = [
  '--query-gpu=name,memory.total,driver_version,compute_cap',
  '--format=csv,noheader,nounits',
] as const;
const CARDS_QUERY_NO_CAPABILITY = [
  '--query-gpu=name,memory.total,driver_version',
  '--format=csv,noheader,nounits',
] as const;

/** Asked only when the first query listed more than one card: each card with its index and uuid, to tell them apart. */
const LIVE_CARDS_QUERY = [
  '--query-gpu=index,uuid,name,memory.total,memory.free',
  '--format=csv,noheader,nounits',
] as const;

/** nvidia-smi is a ~90 ms call; five seconds means a hung driver. */
const TIMEOUT_MS = 5_000;

const lines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');

/**
 * Parses `--query-gpu=name,memory.total,memory.free,utilization.gpu --format=csv,noheader,nounits` (MiB and percent,
 * one line per GPU). The first GPU wins: the studio targets one card. Null when no line fits. The load is null when the
 * column is missing or `[N/A]`, and clamped to 0-100.
 */
export const parseGpuQuery = (
  text: string,
): (Pick<GpuStatus, 'name' | 'totalMb' | 'freeMb'> & { utilizationPct: number | null }) | null => {
  const line = lines(text)[0];
  const match =
    line === undefined ? null : /^(.+?),\s*(\d+),\s*(\d+)(?:,\s*(\d+|\[?N\/A\]?))?$/.exec(line);
  if (match === null) {
    return null;
  }
  const load = Number(match[4]);
  return {
    name: (match[1] ?? '').trim(),
    totalMb: Number(match[2]),
    freeMb: Number(match[3]),
    utilizationPct: match[4] === undefined || !Number.isFinite(load) ? null : Math.min(100, load),
  };
};

/**
 * Parses `--query-gpu=index,uuid,name,memory.total,memory.free --format=csv,noheader,nounits`: every card in the order the
 * driver lists them, with its index and uuid. A line that does not read is dropped.
 */
const parseLiveCards = (text: string): GpuCard[] =>
  lines(text).flatMap((line) => {
    const match = /^(\d+),\s*(\S+),\s*(.+?),\s*(\d+),\s*(\d+)$/.exec(line);
    return match === null
      ? []
      : [
          {
            index: Number(match[1]),
            uuid: match[2] ?? '',
            name: (match[3] ?? '').trim(),
            totalMb: Number(match[4]),
            freeMb: Number(match[5]),
          },
        ];
  });

/**
 * Parses `--query-compute-apps=pid,process_name[,used_memory] --format=csv,noheader,nounits`: one `pid, path[, MiB]`
 * per line (WDDM lists graphics clients too and prints `[N/A]` for the memory; Linux prints it). Names are the
 * executable's file name; `mb` is there only when the driver printed a figure; a pid is listed once; lines that do not
 * parse are dropped.
 */
export const parseComputeApps = (text: string): { pid: number; name: string; mb?: number }[] => {
  const seen = new Map<number, { name: string; mb?: number }>();
  for (const line of lines(text)) {
    const match = /^(\d+),\s*(.+?)(?:,\s*(\d+|\[?N\/A\]?))?$/.exec(line);
    const pid = Number(match?.[1]);
    if (match !== null && pid > 0 && !seen.has(pid)) {
      const name = (match[2] ?? '').split(/[\\/]/).at(-1)?.trim() ?? '';
      seen.set(
        pid,
        match[3] !== undefined && /^\d+$/.test(match[3])
          ? { name, mb: Number(match[3]) }
          : { name },
      );
    }
  }
  return [...seen].map(([pid, app]) => ({ pid, ...app }));
};

/** One NVIDIA card as `nvidia-smi` lists it for the hardware read. */
export interface NvidiaCard {
  readonly name: string;
  /** Total memory in MiB. */
  readonly totalMb: number;
  /** The driver's version as NVIDIA prints it (`617.42`). */
  readonly driver: string;
  /** The compute capability (`8.6`); null when the driver does not print it. */
  readonly computeCap: number | null;
}

const DECIMAL = /^\d+(?:\.\d+)?$/;

/**
 * Parses `--query-gpu=name,memory.total,driver_version[,compute_cap] --format=csv,noheader,nounits`: one card per line, in
 * the order the driver lists them. A line that does not read is dropped; an unprinted capability (`[N/A]`) is null.
 */
export const parseCardsQuery = (text: string): NvidiaCard[] =>
  lines(text).flatMap((line) => {
    const match = /^(.+?),\s*(\d+),\s*(\d+(?:\.\d+)*)(?:,\s*(\S+))?$/.exec(line);
    if (match === null) {
      return [];
    }
    const capability = match[4];
    return [
      {
        name: (match[1] ?? '').trim(),
        totalMb: Number(match[2]),
        driver: match[3] ?? '',
        computeCap:
          capability !== undefined && DECIMAL.test(capability) ? Number(capability) : null,
      },
    ];
  });

/** The tool on PATH (the NVIDIA driver installs it into System32). */
const NVIDIA_SMI = 'nvidia-smi';

/** The real runner: `nvidia-smi` from PATH, hidden window, no shell. */
const runNvidiaSmi: RunNvidiaSmi = (args) =>
  new Promise((resolve, reject) => {
    execFile(
      NVIDIA_SMI,
      [...args],
      { windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error === null) {
          resolve(stdout);
        } else {
          reject(new Error(error.message, { cause: error }));
        }
      },
    );
  });

/**
 * Every NVIDIA card with its driver and compute capability, for the hardware read. A driver that does not know the capability
 * field is asked again without it. Empty when nvidia-smi is missing or fails.
 */
export const readNvidiaCards = async (run: RunNvidiaSmi = runNvidiaSmi): Promise<NvidiaCard[]> => {
  try {
    return parseCardsQuery(await run(CARDS_QUERY));
  } catch {
    // an older driver rejects compute_cap, and a missing tool fails the second call as well: ask once more, then give up
    return parseCardsQuery(await run(CARDS_QUERY_NO_CAPABILITY).catch(() => ''));
  }
};

/** What `makeNvidiaSmiProbe` takes; all optional. */
export interface NvidiaSmiProbeOptions {
  /** Replaces the real `nvidia-smi` call (tests replay recorded output). */
  readonly run?: RunNvidiaSmi;
  /** PIDs that are ours (the engine's), left out of `foreign`. */
  readonly ownPids?: () => readonly number[];
  /** Hears why a reading failed; the probe still answers null. */
  readonly onError?: (error: unknown) => void;
}

/**
 * Reads the GPU through `nvidia-smi`: free and total VRAM, the compute load and the processes
 * the driver lists besides ours. It only reads — no process it lists is ever touched. Answers
 * null when nvidia-smi is missing, fails or prints nothing readable.
 */
export const makeNvidiaSmiProbe = (options: NvidiaSmiProbeOptions = {}): GpuProbe => {
  const run = options.run ?? runNvidiaSmi;
  return {
    read: async () => {
      try {
        const text = await run(GPU_QUERY);
        const gpu = parseGpuQuery(text);
        if (gpu === null) {
          return null;
        }
        const own = new Set(options.ownPids?.() ?? []);
        const apps = await run(APPS_QUERY)
          .catch(() => run(APPS_QUERY_PLAIN))
          .then(parseComputeApps, () => []);
        // card 0 is the diffusion card: its figures are `gpu`, whatever the other cards are
        const cards =
          lines(text).length > 1 ? await run(LIVE_CARDS_QUERY).then(parseLiveCards, () => []) : [];
        return {
          ...gpu,
          foreign: apps.filter((app) => !own.has(app.pid)),
          cards:
            cards.length > 0
              ? cards
              : [{ index: 0, name: gpu.name, totalMb: gpu.totalMb, freeMb: gpu.freeMb }],
        };
      } catch (error) {
        options.onError?.(error);
        return null;
      }
    },
  };
};
