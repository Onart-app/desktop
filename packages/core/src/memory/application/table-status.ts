import { engineAbsenceOf } from '../domain/engine-absence.ts';
import { ownPidsOf, ownVramOf, ramShareOf } from '../domain/ram-share.ts';
import { mayStepToRam } from '../domain/idle.ts';
import { holdersOf } from '../domain/room.ts';
import { fitOf } from './part-fit.ts';
import { rowsOf } from './table-members.ts';
import { ALERT_MS, MINUTE_MS, mibOf } from './table-types.ts';
import { untrackedPartsOf } from './untracked-parts.ts';

import { MEMORY_PROCESS_LIST_MAX } from '@onart/contracts';

import type { IdleMinutes } from '../domain/idle.ts';
import type { RoomPart, RoomSnapshot } from '../domain/room.ts';
import type { FitContext } from './part-fit.ts';
import type { Reading } from './probe.ts';
import type {
  GpuStatus,
  MemoryCause,
  MemoryPart,
  MemoryPartKey,
  MemoryPlacement,
  MemoryStatus,
  ModelMemory,
  RamProcess,
} from '@onart/contracts';
import type { TableContext, Tracked } from './table-types.ts';

// The status of the table (`memory.status`) and the room snapshot the judgement reads, both from the table's parts and its
// last reading.

/** The sum of the figures. */
const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/** A time in ms since the epoch as UTC ISO-8601. */
const isoAt = (ms: number): string => new Date(ms).toISOString();

/** The table's clock now, in ms since the epoch. */
export const nowMsOf = (ctx: TableContext): number => ctx.deps.clock.now().getTime();

/** What a load under way has already put on the card, in MiB: the part's own VRAM, or the engine's progress for it, the larger. */
const takenMb = (ctx: TableContext, part: Tracked): number => {
  const progress = ctx.loadingNow;
  const moved = progress?.key === part.key ? mibOf(progress.doneBytes) : 0;
  return Math.max(part.vramMb ?? 0, moved);
};

/**
 * The loads still to come into one place: the parts loading or waiting for their turn on the lane, with their sizes, before
 * the engine reports them. So a second part (or a second batch) is judged against what the first will take: a load under way
 * counts only what it has not yet taken, since the free VRAM has already fallen by the rest.
 */
const pendingMb = (ctx: TableContext, to: 'vram' | 'ram', except?: MemoryPartKey): number =>
  sum(
    [...ctx.parts.values()]
      .filter((part) => part.key !== except)
      .filter((part) => part.res.state === 'loading' || part.res.state === 'waiting')
      .filter((part) => part.loadTo === to)
      .map((part) =>
        to === 'ram' ? (part.sizeMb ?? 0) : Math.max(0, (part.sizeMb ?? 0) - takenMb(ctx, part)),
      ),
  );

/**
 * The engine's VRAM: what its allocator reserves (our held parts are in it). The reserve is never less than our held
 * parts' own VRAM: an engine that reports a smaller figure (the stub reports none) must not leave a held part to be counted
 * again as another program's. A reading with no answer from the engine keeps its last reserve until the engine stops.
 */
export const engineMbOf = (ctx: TableContext): number => {
  const heldMb = sum(
    [...ctx.parts.values()].filter((part) => part.role !== 'llm').map((part) => part.vramMb ?? 0),
  );
  return Math.max(ctx.reserveMb, heldMb);
};

/** The programs the OS counter gives a figure above 0 that the GPU's own list does not name; none while the counter is unread. */
const counterOnlyOf = (
  ctx: TableContext,
  listed: readonly { readonly pid: number }[],
): { pid: number; name: string }[] => {
  const table = ctx.current?.processes ?? null;
  if (ownVramOf(table) === null) {
    return [];
  }
  const named = new Set(listed.map((app) => app.pid));
  return (table?.samples ?? [])
    .filter((sample) => !named.has(sample.pid) && Math.round(sample.vramMb ?? 0) > 0)
    .map((sample) => ({ pid: sample.pid, name: sample.name }));
};

/**
 * The programs on the GPU that are not the studio's own: the reading's, less every process of our tree, each with its VRAM
 * (the OS's counter when it counted the process, else the figure nvidia-smi printed, else none), the biggest first, at most
 * {@link MEMORY_PROCESS_LIST_MAX}. A program the counter sees with a figure that nvidia-smi does not list (the desktop's
 * window manager is one) joins with its counter figure and its image name.
 */
const foreignOf = (ctx: TableContext): NonNullable<Reading['gpu']>['foreign'] => {
  const own = ownPidsOf(ctx.current?.processes ?? null);
  const sizes = ownVramOf(ctx.current?.processes ?? null)?.byPid;
  const withSize = (app: { pid: number; name: string; mb?: number }) => {
    const counted = sizes?.get(app.pid);
    const mb =
      counted !== undefined && (counted > 0 || app.mb === undefined) ? Math.round(counted) : app.mb;
    return mb === undefined
      ? { pid: app.pid, name: app.name }
      : { pid: app.pid, name: app.name, mb };
  };
  const listed = ctx.current?.gpu?.foreign ?? [];
  return [...listed, ...counterOnlyOf(ctx, listed)]
    .filter((process) => !own.has(process.pid))
    .map(withSize)
    .sort((a, b) => (b.mb ?? -1) - (a.mb ?? -1))
    .slice(0, MEMORY_PROCESS_LIST_MAX);
};

/**
 * The other programs' private sets from the process table, biggest first, at most {@link MEMORY_PROCESS_LIST_MAX}; a process
 * that holds under a megabyte is no row. Empty without a table or when none of our roots is found in it (then «ours» is not told).
 */
const othersOf = (ctx: TableContext): RamProcess[] => {
  const table = ctx.current?.processes ?? null;
  const own = ownPidsOf(table);
  if (table === null || own.size === 0) {
    return [];
  }
  return table.samples
    .filter((sample) => !own.has(sample.pid))
    .map((sample) => ({ pid: sample.pid, name: sample.name, mb: Math.round(sample.privateMb) }))
    .filter((row) => row.mb > 0)
    .sort((a, b) => b.mb - a.mb)
    .slice(0, MEMORY_PROCESS_LIST_MAX);
};

/** The load a part shows while it loads: the engine's own word on it when it tells this part's, else the engine's start. */
const loadingOf = (ctx: TableContext, part: Tracked): MemoryPart['loading'] => {
  if (part.res.state !== 'loading') {
    return null;
  }
  const progress = ctx.loadingNow?.key === part.key ? ctx.loadingNow : undefined;
  return {
    phase: progress?.phase ?? 'engine',
    startedAt: isoAt(part.loadingSinceMs ?? nowMsOf(ctx)),
    expectSec: null,
    doneMb: progress?.phase === 'vram' ? mibOf(progress.doneBytes) : null,
  };
};

/** The two idle deadlines of a loaded part that is free to idle; `undefined` while it is in use or needed. */
const idleOf = (part: Tracked, minutes: IdleMinutes, needed: ReadonlySet<MemoryPartKey>) => {
  if (part.res.state !== 'loaded' || part.use !== null || needed.has(part.key)) {
    return undefined;
  }
  const toRam =
    part.role !== 'llm' &&
    part.res.place === 'vram' &&
    mayStepToRam(part.placement) &&
    minutes.toRam !== null
      ? isoAt(part.lastUseMs + minutes.toRam * MINUTE_MS)
      : null;
  const out = minutes.out === null ? null : isoAt(part.lastUseMs + minutes.out * MINUTE_MS);
  return { toRamAt: toRam, outAt: out };
};

/**
 * The causes an absent part keeps showing under «Автоматично»: the ones that say why it is gone (an idle step, an
 * engine exit, pressure, the room an LLM took, an OOM recovery). A cause that only names who unloaded it (the user, an agent, a
 * job) or an old auto load is dropped there, so the row reads «не в памʼяті | автоматично».
 */
const LASTING_ABSENT_CAUSES: readonly MemoryCause['kind'][] = [
  'idle',
  'engine-exit',
  'pressure',
  'room',
  'recovery',
];

/** The cause a row shows: the part's own, except a stale one of an absent part whose type loads by itself. */
const shownCause = (part: Tracked): MemoryCause | undefined => {
  const cause = part.res.cause;
  if (cause === undefined || !part.auto || part.res.state !== 'absent') {
    return cause;
  }
  return LASTING_ABSENT_CAUSES.includes(cause.kind) ? cause : undefined;
};

/** Whether the part's type is «Автоматично» now (see `PartTable.autoOf`). */
export const autoOf = (ctx: TableContext, part: Pick<Tracked, 'loadType'>): boolean =>
  ctx.deps.config.autoLoad()[part.loadType];

/** Where the part is chosen to load, whatever the switch says (see `PartTable.whereOf`); a part on the CPU has RAM only. */
export const whereOf = (ctx: TableContext, part: Tracked): MemoryPlacement =>
  part.device === 'cpu' ? 'ram' : ctx.deps.config.where(part.key, part.loadType);

/**
 * Whether the part needs a restart to take its settings: the runtime says so (another model or device is chosen), or the held
 * helper runs elsewhere than the fixed place chosen for it (`auto` is satisfied anywhere). The helper is the one part a setting
 * cannot move, since moving it means restarting it, so it reads as stale instead; its restart starts it at its place. Nothing
 * restarts by itself.
 */
const staleOf = (ctx: TableContext, part: Tracked): boolean => {
  const where = whereOf(ctx, part);
  return (
    part.stale ||
    (part.role === 'llm' &&
      part.res.state === 'loaded' &&
      where !== 'auto' &&
      part.res.place !== null &&
      part.res.place !== where)
  );
};

/** One part as the window shows it. */
const toPart = (
  ctx: TableContext,
  part: Tracked,
  minutes: IdleMinutes,
  room: FitContext,
): MemoryPart => {
  const { needed } = room;
  const idle = idleOf(part, minutes, needed);
  const fit = fitOf(part, room);
  const cause = shownCause(part);
  return {
    key: part.key,
    role: part.role,
    loadType: part.loadType,
    name: part.name,
    ...(part.file === undefined ? {} : { file: part.file }),
    models: part.models,
    chosen: part.chosen,
    // Every part here came from a hold of ours; the engine's foreign files come from the reading's untracked list.
    untracked: false,
    device: part.device,
    cpuAllowed: part.cpuAllowed,
    ...(part.gpuKey === undefined ? {} : { gpuKey: part.gpuKey }),
    state: part.res.state,
    place: part.res.place,
    sizeMb: part.sizeMb,
    sizeFrom: part.sizeFrom,
    vramMb: part.vramMb,
    ramMb: part.ramMb,
    ramApprox: false,
    loading: loadingOf(ctx, part),
    use: part.use,
    neededBy: needed.has(part.key) ? 1 : 0,
    auto: part.auto,
    where: whereOf(ctx, part),
    placement: part.placement,
    parked: part.parked,
    stale: staleOf(ctx, part),
    ...(part.room === undefined ? {} : { room: part.room }),
    ...(fit === undefined ? {} : { fit }),
    ...(cause === undefined ? {} : { cause }),
    ...(idle === undefined ? {} : { idle }),
    ...(part.res.error === undefined ? {} : { error: part.res.error }),
  };
};

/**
 * What the studio holds in VRAM: the engine's own (its reserve, our held parts included) and the LLM, or what
 * the OS counts for our whole tree (context, shell and all) when that is more, taken at most as the card holds in all (the
 * process table may be a few seconds old).
 */
const onartVramOf = (
  ctx: TableContext,
  gpuNow: Pick<GpuStatus, 'totalMb' | 'freeMb'>,
  llmMb: number,
): number => {
  const osMb = ownVramOf(ctx.current?.processes ?? null)?.totalMb ?? 0;
  const usedMb = Math.max(0, gpuNow.totalMb - gpuNow.freeMb);
  return Math.round(Math.max(engineMbOf(ctx) + llmMb, Math.min(usedMb, osMb)));
};

/** The GPU figures of the status: the reading's, with our VRAM and other programs'; `null` without a reading. */
const gpuOf = (ctx: TableContext): ModelMemory['gpu'] => {
  const gpuNow = ctx.current?.gpu ?? null;
  if (gpuNow === null) {
    return null;
  }
  const llmMb = ctx.current?.llm?.vramMb ?? 0;
  const onartMb = onartVramOf(ctx, gpuNow, llmMb);
  // who holds the VRAM, by the same arithmetic as a refusal's room, on the reading itself (not less what is still loading)
  const holders = holdersOf({
    ...snapshotOf(ctx),
    gpu: { totalMb: gpuNow.totalMb, freeMb: gpuNow.freeMb },
    engineMb: Math.max(0, onartMb - llmMb),
  });
  return {
    totalMb: gpuNow.totalMb,
    freeMb: gpuNow.freeMb,
    utilizationPct: gpuNow.utilizationPct ?? null,
    onartMb,
    othersMb: holders.find((holder) => holder.who === 'others')?.mb ?? 0,
    foreign: foreignOf(ctx),
    holders,
  };
};

/**
 * The RAM figures of the status: the reading's, with what the studio's own processes hold in it and, inside that,
 * what our models hold: the RAM of held engine parts (`size − vram`) and the LLM's size when it runs on the CPU.
 */
const ramOf = (ctx: TableContext, all: readonly Tracked[]): ModelMemory['ram'] => {
  const ram = ctx.current?.ram ?? null;
  return ram === null ? null : { ...ram, ...ramShareIn(ctx, ram, all), others: othersOf(ctx) };
};

/** What the studio holds in RAM and who holds the rest, from the reading and our models' share of it. */
const ramShareIn = (ctx: TableContext, ram: MemoryStatus, all: readonly Tracked[]) => {
  const held = (part: Tracked): boolean =>
    part.res.state === 'loaded' || part.res.state === 'offloading';
  const engineMb = sum(
    all.filter((part) => part.role !== 'llm' && held(part)).map((part) => part.ramMb ?? 0),
  );
  const llm = ctx.parts.get('llm');
  const llmMb = llm !== undefined && held(llm) && llm.res.place === 'ram' ? (llm.sizeMb ?? 0) : 0;
  return ramShareOf(ram, ctx.current?.processes ?? null, engineMb + llmMb);
};

/** The engine as the window shows it: its lifecycle and the exit alert while it stands, with the waiting jobs counted now. */
const engineOf = (ctx: TableContext): ModelMemory['engine'] => {
  const stale = ctx.alert !== undefined && nowMsOf(ctx) - Date.parse(ctx.alert.at) > ALERT_MS;
  if (stale) {
    ctx.alert = undefined;
  }
  const waiting = ctx.alert === undefined ? 0 : ctx.deps.demand.waiting();
  // No job waits any more (the queue was cleared): there is nothing for «Завантажити потрібне» to load, so no row.
  const alert =
    ctx.alert === undefined || waiting === 0
      ? null
      : { by: ctx.alert.by, at: ctx.alert.at, waiting };
  const state = ctx.engine?.state ?? 'stopped';
  const absent = engineAbsenceOf(ctx.install, ctx.engine?.state);
  if (ctx.engine === null && alert === null && absent === null) {
    return null;
  }
  return { state, absent, alert };
};

/** The whole status from the last reading (`memory.status` and the `memory.changed` data both read it). */
export const buildStatus = (ctx: TableContext): ModelMemory => {
  const minutes = ctx.deps.config.idleMinutes();
  const needed = ctx.deps.demand.needed();
  const all = [...ctx.parts.values()];
  const fresh = ctx.current?.fresh ?? false;
  const laneKeys = new Set(ctx.hooks.laneStatus()?.keys);
  const room: FitContext = {
    snap: snapshotOf(ctx),
    parts: all,
    needed,
    busy: (key) => laneKeys.has(key),
    fresh,
  };
  return {
    at: ctx.deps.clock.now().toISOString(),
    fresh,
    gpu: gpuOf(ctx),
    ram: ramOf(ctx, all),
    cpuLoadPct: null,
    engine: engineOf(ctx),
    parts: [
      ...rowsOf(all, (part) => toPart(ctx, part, minutes, room)),
      ...untrackedPartsOf(ctx.current?.engine, all),
    ],
    lane: ctx.hooks.laneStatus(),
    autoLoad: ctx.deps.config.autoLoad(),
    transitions: [...ctx.ring],
  };
};

/** The LLM when it holds VRAM now (loaded or loading), with its figure; `null` otherwise. */
const llmInVramOf = (ctx: TableContext): RoomSnapshot['llm'] => {
  const llm = ctx.parts.get('llm');
  if (
    llm === undefined ||
    (llm.res.state !== 'loaded' && llm.res.state !== 'loading') ||
    (llm.vramMb ?? 0) === 0
  ) {
    return null;
  }
  return {
    name: llm.name,
    vramMb: llm.vramMb ?? 0,
    parkable: llm.res.state === 'loaded' && llm.placement === 'auto' && llm.use === null,
  };
};

/** What the studio holds in VRAM for a ceiling to count (the figure the window shows), less the helper's when it is the one judging its own start. */
const heldVramMb = (ctx: TableContext, except: MemoryPartKey | undefined): number => {
  const gpuNow = ctx.current?.gpu ?? null;
  const llmMb = ctx.current?.llm?.vramMb ?? 0;
  if (gpuNow === null) {
    return 0;
  }
  // the helper judging its own start is not its own rival: what it holds now is the room it asks for
  return onartVramOf(ctx, gpuNow, llmMb) - (except === 'llm' ? llmMb : 0);
};

/** What the studio holds in RAM for a ceiling to count: the share its processes and models hold. */
const heldRamMb = (ctx: TableContext): number => {
  const ramNow = ctx.current?.ram ?? null;
  return ramNow === null ? 0 : ramShareIn(ctx, ramNow, [...ctx.parts.values()]).onartMb;
};

/**
 * How much more of each memory the studio may take within its ceilings: the ceiling less what the studio holds now (the
 * same figures the window shows as its own) and what is still coming in; `null` for a memory with no ceiling. `undefined` while neither
 * has a ceiling, so the snapshot is then what it always was.
 */
const capRoomOf = (
  ctx: TableContext,
  pending: { readonly vramMb: number; readonly ramMb: number },
  except?: MemoryPartKey,
): RoomSnapshot['capRoom'] => {
  const caps = ctx.deps.config.caps();
  if (caps.vramMb === null && caps.ramMb === null) {
    return undefined;
  }
  return {
    vramMb: caps.vramMb === null ? null : caps.vramMb - heldVramMb(ctx, except) - pending.vramMb,
    ramMb: caps.ramMb === null ? null : caps.ramMb - heldRamMb(ctx) - pending.ramMb,
  };
};

/**
 * The room the judgement sees: VRAM and RAM less what is loading, our parts in VRAM, the LLM, the other programs. `except`
 * leaves one part's own pending load out of the figures: the part judging its own room (the helper's start) is not its own rival.
 */
export const snapshotOf = (ctx: TableContext, except?: MemoryPartKey): RoomSnapshot => {
  const pendingVram = pendingMb(ctx, 'vram', except);
  const pendingRam = pendingMb(ctx, 'ram', except);
  const ours: RoomPart[] = [...ctx.parts.values()]
    .filter(
      (part) => part.role !== 'llm' && ((part.vramMb ?? 0) > 0 || part.res.state === 'loaded'),
    )
    .map((part) => ({
      key: part.key,
      name: part.name,
      vramMb: part.vramMb ?? 0,
      sizeMb: part.sizeMb ?? part.vramMb ?? 0,
      inUse: part.use !== null,
      placement: part.placement,
      onCpu: part.device === 'cpu',
    }));
  const llmInVram = llmInVramOf(ctx);
  const gpuNow = ctx.current?.gpu ?? null;
  const engine = ctx.current?.engine ?? null;
  return {
    gpu:
      gpuNow === null
        ? null
        : { totalMb: gpuNow.totalMb, freeMb: Math.max(0, gpuNow.freeMb - pendingVram) },
    ram: ctx.current?.ram ? { freeMb: Math.max(0, ctx.current.ram.freeMb - pendingRam) } : null,
    ours,
    llm: llmInVram,
    engineMb: engineMbOf(ctx),
    engineCacheMb:
      engine === null ? 0 : mibOf(Math.max(0, engine.reservedBytes - engine.allocatedBytes)),
    foreign: foreignOf(ctx).map((process) => process.name),
    capRoom: capRoomOf(ctx, { vramMb: pendingVram, ramMb: pendingRam }, except),
  };
};
