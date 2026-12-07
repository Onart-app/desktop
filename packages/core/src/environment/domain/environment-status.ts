import type { EnginePart, EnvironmentStatus, InstallBytes, TorchBuild } from '@onart/contracts';

/** The installing state of {@link EnvironmentStatus}. */
export type InstallingStatus = Extract<EnvironmentStatus, { state: 'installing' }>;

/** A node pack of the engine: its folder name and the commit it was fetched at. */
export interface EnginePack {
  readonly name: string;
  readonly commit: string;
}

/** What the app pins now for the installed build: the ComfyUI version and commit, the lock, and the node packs. */
export interface ShippedEnvironment {
  /** The ComfyUI tag the app pins. */
  readonly version: string;
  /** The ComfyUI commit the app pins. */
  readonly commit: string;
  /** sha256 of the lock the app ships for the installed build (LF). */
  readonly lock: string;
  readonly packs: readonly EnginePack[];
}

/** What is installed, as the install record tells. */
export interface InstalledEnvironment {
  /** The ComfyUI tag, e.g. `v0.40.0`. */
  readonly version: string;
  /** The ComfyUI commit the record names. */
  readonly commit: string;
  /** The node packs the record names (none for a record from before the packs). */
  readonly packs: readonly EnginePack[];
  /** sha256 of the installed lock of its torch build (LF). */
  readonly lock: string;
  /** The torch build the record names; absent for a record that names none (`cu130`). */
  readonly build?: TorchBuild;
  /** True when the install's torch check found no device: the engine runs on the processor. */
  readonly cpu?: boolean;
}

/**
 * One progress event of the installer (infra's `InstallStepEvent` has this shape, so the server
 * hands it over as it is).
 */
export interface InstallProgress {
  readonly step: string;
  /** 1-based position of the step. */
  readonly index: number;
  readonly total: number;
  readonly label: string;
  readonly state: 'running' | 'done' | 'skipped' | 'failed';
  /** A note: a command about to run, a finding, a uv summary line. */
  readonly line?: string;
  /** Set on uv's «Resolved / Prepared / Installed N packages» lines. */
  readonly uv?: { readonly phase: string; readonly count: number };
  /** The bytes of the whole run's downloads so far. */
  readonly bytes?: InstallBytes;
}

/**
 * The bytes a run reports after `next` arrived: neither figure ever falls, so a late or repeated event cannot take the bar or the
 * total back. `open` is the latest report's (it names the download running now); `before` is kept while `next` says nothing.
 */
export const grownBytes = (
  before: InstallBytes | undefined,
  next: InstallBytes | undefined,
): InstallBytes | undefined => {
  if (next === undefined) {
    return before;
  }
  return {
    done: Math.max(before?.done ?? 0, next.done),
    total: Math.max(before?.total ?? 0, next.total),
    ...(next.open === undefined ? {} : { open: next.open }),
  };
};

/** The shortest gap between two published notes of the same step. */
export const PROGRESS_GAP_MS = 500;

/** What `status` shows between the claim of a run and the installer's first event. */
export const STARTING: InstallingStatus = {
  state: 'installing',
  step: 'preflight',
  index: 0,
  total: 0,
  label: 'starting',
};

/** Whether the packs the app pins are not the ones the record names (a pack added, moved or gone from the pins). */
const packsDiffer = (installed: readonly EnginePack[], shipped: readonly EnginePack[]): boolean => {
  const key = (pack: EnginePack): string => `${pack.name}@${pack.commit}`;
  const have = new Set(installed.map(key));
  return shipped.length !== installed.length || shipped.some((pack) => !have.has(key(pack)));
};

/** What differs between what the engine runs and what the app pins, in the order ComfyUI, packages, pack. */
const partsBehind = (
  installed: InstalledEnvironment,
  shipped: ShippedEnvironment,
): EnginePart[] => [
  ...(installed.commit === shipped.commit ? [] : ['comfyui' as const]),
  ...(installed.lock === shipped.lock ? [] : ['packages' as const]),
  ...(packsDiffer(installed.packs, shipped.packs) ? ['pack' as const] : []),
];

/**
 * Whether bringing the installed engine to what the app pins needs a new engine built beside it: ComfyUI or the packages moved,
 * or a recorded pack is gone or at another commit. Only a pinned pack that the record lacks is added to the engine in use
 * (a few kilobytes beside several gigabytes); nothing differing at all is no update, so nothing is built.
 */
export const buildsAside = (
  installed: InstalledEnvironment,
  shipped: ShippedEnvironment,
): boolean => {
  const behind = partsBehind(installed, shipped);
  const pinned = new Set(shipped.packs.map((pack) => `${pack.name}@${pack.commit}`));
  const recordedKept = installed.packs.every((pack) => pinned.has(`${pack.name}@${pack.commit}`));
  return behind.length > 0 && (behind.some((part) => part !== 'pack') || !recordedKept);
};

/**
 * The state on disk: nothing installed, installed, or installed with something that differs from what the app pins now for the
 * installed build: the ComfyUI commit, the lock or a pack (`shipped` undefined = the app pins nothing to compare with).
 */
export const diskStatus = (
  installed: InstalledEnvironment | undefined,
  shipped: ShippedEnvironment | undefined,
): EnvironmentStatus => {
  if (installed === undefined) {
    return { state: 'not-installed' };
  }
  const torch = {
    ...(installed.build === undefined ? {} : { build: installed.build }),
    ...(installed.cpu === true ? { cpu: true as const } : {}),
  };
  const [first, ...rest] = shipped === undefined ? [] : partsBehind(installed, shipped);
  if (shipped !== undefined && first !== undefined) {
    return {
      state: 'needs-sync',
      version: installed.version,
      lock: installed.lock,
      shippedLock: shipped.lock,
      which: [first, ...rest],
      to: shipped.version,
      ...torch,
    };
  }
  return { state: 'installed', version: installed.version, lock: installed.lock, ...torch };
};

/**
 * The installing state after a `running` event: a new step starts without a note, a note of
 * the same step replaces the previous one, and the step-start event keeps the note it had; uv's
 * summary (`uv`) follows the same rule.
 */
export const installingFrom = (
  event: InstallProgress,
  before: InstallingStatus,
): InstallingStatus => {
  const same = event.step === before.step;
  const note = event.line ?? (same ? before.note : undefined);
  const uv = event.uv ?? (same ? before.uv : undefined);
  // the bytes are the whole run's: they carry over a new step
  const bytes = grownBytes(before.bytes, event.bytes);
  return {
    state: 'installing',
    step: event.step,
    index: event.index,
    total: event.total,
    label: event.label,
    ...(note === undefined ? {} : { note }),
    ...(uv === undefined ? {} : { uv }),
    ...(bytes === undefined ? {} : { bytes }),
  };
};

/** Whether a download was announced or ended between two states of a step: the run's total or the open file changed. */
const downloadMoved = (before: InstallingStatus, next: InstallingStatus): boolean =>
  before.bytes?.total !== next.bytes?.total || before.bytes?.open?.name !== next.bytes?.open?.name;

/** Whether a note, uv's summary or the count of bytes done changed between two states of a step. */
const detailMoved = (before: InstallingStatus, next: InstallingStatus): boolean => {
  const uvKey = (status: InstallingStatus): string | undefined =>
    status.uv && `${status.uv.phase}:${String(status.uv.count)}`;
  return (
    before.note !== next.note ||
    uvKey(before) !== uvKey(next) ||
    before.bytes?.done !== next.bytes?.done
  );
};

/**
 * Whether `next` goes to the event stream: a new step always does, and so does a download announced or ended (uv names its files in
 * one burst at the step's start and is then silent for minutes, so a held-back announcement would never show); a changed note, uv
 * summary or count of bytes done of the same step only when {@link PROGRESS_GAP_MS} passed since the last one, so uv's lines cannot
 * flood the 10 000-event store.
 */
export const shouldPublish = (
  last: { readonly status: InstallingStatus; readonly at: number } | undefined,
  next: InstallingStatus,
  nowMs: number,
): boolean => {
  if (last?.status.step !== next.step || downloadMoved(last.status, next)) {
    return true;
  }
  return detailMoved(last.status, next) && nowMs - last.at >= PROGRESS_GAP_MS;
};
