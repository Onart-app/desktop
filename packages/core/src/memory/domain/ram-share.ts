import { sameInstant } from '@onart/contracts';

import type { MemoryStatus, RamProcess, RoomHolder } from '@onart/contracts';

// Who holds the PC's RAM: the studio's own processes, and the rest. Pure; the process table is read elsewhere.

/** One process of the PC's process table: its private working set (what Task Manager's «Memory» column shows) and its image name. */
export interface ProcessSample {
  readonly pid: number;
  readonly parentPid: number;
  /** UTC ISO-8601 with milliseconds: the process's own start, the identity a recorded process is matched by. */
  readonly startedAt: string;
  /** Private working set in MB, unrounded. */
  readonly privateMb: number;
  /** The whole working set in MB, mapped pages included (a mapped model file is here and in no private set); absent = no more than the private one. */
  readonly workingMb?: number;
  /** The video memory the OS counts for the process in MB (its `Local Usage`); absent when the counter could not be read. */
  readonly vramMb?: number;
  /** The image name, only ever shown. */
  readonly name: string;
}

/**
 * A process the studio started or recorded: the root of a tree that counts as its own. `startedAt` is the start the record
 * names (a root counts only when the process with this PID started at that very instant); `null` for the server itself.
 */
export interface OwnRoot {
  readonly pid: number;
  readonly startedAt: string | null;
}

/** The process table at one moment, with the roots read for it. */
export interface ProcessReading {
  /** UTC ISO-8601: when the table was read. */
  readonly at: string;
  readonly samples: readonly ProcessSample[];
  readonly roots: readonly OwnRoot[];
}

/** The helper's server image: it maps its model file, so its whole working set is ours, not only the private part. */
const MAPPING_IMAGE = /^llama-server(\.exe)?$/i;

/** What a process of ours holds in RAM: its private working set, and for the helper's server the mapped weights too. Also lists the biggest of ours by the same figure. */
const heldMbOf = (sample: ProcessSample): number =>
  MAPPING_IMAGE.test(sample.name)
    ? Math.max(sample.privateMb, sample.workingMb ?? 0)
    : sample.privateMb;

/** How many of the other programs' images the share names (the biggest). */
const MAX_OTHER_NAMES = 5;
/** The studio's processes listed at most, biggest first: the status stays bounded. */
const MAX_OWN_PROCESSES = 64;

/** What `ramShareOf` says of the RAM, beside the machine's totals. */
export interface RamShare {
  /** What the studio holds: its processes' private working sets, never less than the models' share. */
  readonly onartMb: number;
  /** The part of it our models account for (held engine parts' RAM, the LLM on the CPU). */
  readonly modelsMb: number;
  /** The rest of the used memory. */
  readonly othersMb: number;
  /** Of `othersMb`, what no program's private set holds (pools, cache, drivers, mapped files); 0 without a process table. */
  readonly unclaimedMb: number;
  /** `processes` when a process table gave `onartMb`, `models` when there was none. */
  readonly oursFrom: 'processes' | 'models';
  readonly holders: RoomHolder[];
  readonly processes: RamProcess[];
}

/** Whether `child` started no earlier than `parent`; a child older than its parent PID's process is a leftover of a PID reused since. */
const startedAfter = (child: ProcessSample, parent: ProcessSample): boolean =>
  Date.parse(child.startedAt) >= Date.parse(parent.startedAt);

/**
 * The studio's own processes: the recorded roots that still are the recorded process (the PID and the very start), and each
 * descendant by parent PID that did not start before its parent (a recycled parent PID names no child of ours).
 */
const ownProcesses = (reading: ProcessReading): ProcessSample[] => {
  const byPid = new Map(reading.samples.map((sample) => [sample.pid, sample]));
  const children = new Map<number, ProcessSample[]>();
  for (const sample of reading.samples) {
    children.set(sample.parentPid, [...(children.get(sample.parentPid) ?? []), sample]);
  }
  const found = new Map<number, ProcessSample>();
  const queue = reading.roots.flatMap((root) => {
    const sample = byPid.get(root.pid);
    return sample !== undefined &&
      (root.startedAt === null || sameInstant(root.startedAt, sample.startedAt))
      ? [sample]
      : [];
  });
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (found.has(next.pid)) {
      continue;
    }
    found.set(next.pid, next);
    const parent = next;
    queue.push(...(children.get(parent.pid) ?? []).filter((child) => startedAfter(child, parent)));
  }
  return [...found.values()];
};

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/** The PIDs of the studio's own processes in a process table; none without one. */
export const ownPidsOf = (reading: ProcessReading | null): ReadonlySet<number> =>
  new Set(reading === null ? [] : ownProcesses(reading).map((sample) => sample.pid));

/**
 * The video memory the OS counts for the studio's own processes (engine, helper, shell), in MB, and for each process by PID;
 * `null` when the table gave none: no table, no root of ours found, or the counter unread. A process with no entry holds none.
 */
export const ownVramOf = (
  reading: ProcessReading | null,
): { readonly totalMb: number; readonly byPid: ReadonlyMap<number, number> } | null => {
  if (!reading?.samples.some((sample) => sample.vramMb !== undefined)) {
    return null;
  }
  const own = ownProcesses(reading);
  return own.length === 0
    ? null
    : {
        totalMb: sum(own.map((sample) => sample.vramMb ?? 0)),
        byPid: new Map(reading.samples.map((sample) => [sample.pid, sample.vramMb ?? 0])),
      };
};

/** The other programs' images, grouped by name, the biggest first. */
const otherNames = (others: readonly ProcessSample[]): string[] => {
  const byName = new Map<string, number>();
  for (const sample of others) {
    byName.set(sample.name, (byName.get(sample.name) ?? 0) + sample.privateMb);
  }
  return [...byName]
    .filter(([name, mb]) => name !== '' && mb >= 1)
    .sort(([, a], [, b]) => b - a)
    .slice(0, MAX_OTHER_NAMES)
    .map(([name]) => name);
};

/**
 * Splits the used RAM into the studio's own and the others'. «Ours» is what the process table says the studio's processes hold
 * (private working sets: the figure Task Manager shows by default), raised to the models' share when that is more, since mapped
 * weights may sit outside the private set. With no process table the models' share is all we know of ours.
 */
export const ramShareOf = (
  ram: MemoryStatus,
  reading: ProcessReading | null,
  modelsMb: number,
): RamShare => {
  const own = reading === null ? [] : ownProcesses(reading);
  const ownPids = new Set(own.map((sample) => sample.pid));
  // a table in which none of our roots is found (the server itself should always be) says nothing about ours
  const fromProcesses = reading !== null && own.length > 0;
  const onartMb = Math.round(Math.max(sum(own.map(heldMbOf)), modelsMb));
  const usedMb = Math.max(0, ram.totalMb - ram.freeMb);
  const othersMb = Math.max(0, usedMb - onartMb);
  const others = fromProcesses ? reading.samples.filter((sample) => !ownPids.has(sample.pid)) : [];
  const names = otherNames(others);
  // used memory that is in no program's private set: the system's pools, cache, drivers and mapped files
  const unclaimedMb = fromProcesses
    ? Math.round(Math.max(0, othersMb - sum(others.map((sample) => sample.privateMb))))
    : 0;
  const holders: RoomHolder[] = [
    ...(onartMb > 0 ? [{ who: 'ours' as const, mb: onartMb, names: [] }] : []),
    ...(othersMb > 0 ? [{ who: 'others' as const, mb: othersMb, names }] : []),
  ];
  return {
    onartMb,
    modelsMb: Math.round(modelsMb),
    othersMb,
    unclaimedMb,
    oursFrom: fromProcesses ? 'processes' : 'models',
    holders,
    processes: own
      .map((sample) => ({ pid: sample.pid, name: sample.name, mb: Math.round(heldMbOf(sample)) }))
      .sort((a, b) => b.mb - a.mb)
      .slice(0, MAX_OWN_PROCESSES),
  };
};
