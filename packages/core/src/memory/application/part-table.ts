import { partLoadType } from '@onart/contracts';

import { engineAbsenceOf } from '../domain/engine-absence.ts';
import { absentResidency, moveResidency } from '../domain/residency.ts';

import { autoOf, buildStatus, engineMbOf, whereOf, nowMsOf, snapshotOf } from './table-status.ts';
import { LOAD_ENTRY_STATES, PART_RING_SIZE, RING_SIZE, mibOf } from './table-types.ts';

import type { MemoryPartKey, MemoryPlace, ResidencyState } from '@onart/contracts';
import type { EnginePart } from './ports.ts';
import type { Reading } from './probe.ts';
import type {
  Change,
  PartTable,
  PartTableDeps,
  PartTableHooks,
  TableContext,
  Tracked,
} from './table-types.ts';

export { RING_SIZE, mibOf } from './table-types.ts';
export type {
  EngineLife,
  PartTable,
  PartTableDeps,
  PartTableHooks,
  Tracked,
  Transition,
} from './table-types.ts';

/** Stamps the times a change sets: the start of a load, the last use of a loaded part, and the clear of a gone one's figures. */
const stampTimes = (
  ctx: TableContext,
  part: Tracked,
  from: ResidencyState,
  to: ResidencyState,
): void => {
  if (to === 'loading') {
    part.loadingSinceMs = nowMsOf(ctx);
  }
  if (to === 'loaded' && LOAD_ENTRY_STATES.includes(from)) {
    part.lastUseMs = nowMsOf(ctx);
  }
  if (to === 'absent') {
    part.vramMb = null;
    part.ramMb = null;
    if (!part.parked) {
      part.placement = null; // a parked helper keeps its placement: it comes back where it was
    }
  }
};

/** Writes one change to a part and, for a change of state or a pressure cause, to the ring and to `memory.changed`. */
const recordChange = (ctx: TableContext, part: Tracked, change: Change): void => {
  const from = part.res.state;
  const to = change.to;
  part.res = moveResidency(part.res, to, {
    place: change.place,
    cause: change.cause,
    ...(change.error === undefined ? {} : { error: change.error }),
  });
  stampTimes(ctx, part, from, to);
  if (from !== to || change.cause.kind === 'pressure') {
    ctx.ring.push({ key: part.key, name: part.name, from, to, cause: change.cause });
    ctx.ring.splice(0, Math.max(0, ctx.ring.length - RING_SIZE));
    ctx.deps.events.publish({
      type: 'memory.changed',
      data: { status: buildStatus(ctx), change: { key: part.key, from, to, cause: change.cause } },
    });
  }
  ctx.hooks.armIdle();
};

/** A part not seen before: absent, not chosen, no placement. */
const newTracked = (ctx: TableContext, spec: EnginePart): Tracked => ({
  key: spec.key,
  role: spec.role,
  spec,
  name: ctx.deps.nameOf?.(spec.key) ?? spec.class,
  file: spec.file,
  models: [],
  device: 'gpu',
  rests: false,
  cpuAllowed: false,
  gpuKey: undefined,
  partOf: undefined,
  chosen: false,
  loadType: partLoadType(spec),
  auto: autoOf(ctx, { loadType: partLoadType(spec) }),
  stale: false,
  sizeMb: null,
  sizeFrom: 'estimate',
  vramMb: null,
  ramMb: null,
  placement: null,
  parked: false,
  res: absentResidency(spec.key),
  use: null,
  room: undefined,
  loadTo: undefined,
  lastUseMs: nowMsOf(ctx),
  loadingSinceMs: undefined,
});

/**
 * `PartTable.setReading`: the reading is the current one, and what the engine told in it (its reserve, the load under way) is
 * kept until the engine answers again or stops, so a reading it did not answer leaves them as they were.
 */
const takeReading = (ctx: TableContext, reading: Reading): void => {
  ctx.current = reading;
  if (reading.engine !== null) {
    ctx.reserveMb = mibOf(reading.engine.reservedBytes);
    ctx.loadingNow = reading.engine.loading;
  }
};

/** `PartTable.setEngine`: an engine that stopped or failed holds nothing any more. */
const takeEngine = (ctx: TableContext, engine: TableContext['engine']): void => {
  ctx.engine = engine;
  if (engine === null || engine.state === 'stopped' || engine.state === 'failed') {
    ctx.reserveMb = 0;
    ctx.loadingNow = undefined;
  }
};

/** `PartTable.setInstall` over a table's context. */
const installSetterOf =
  (ctx: TableContext): PartTable['setInstall'] =>
  (install) => {
    const before = engineAbsenceOf(ctx.install, ctx.engine?.state);
    ctx.install = install;
    // the window reads the reason from the status: a change of it is announced, as nothing else tells the window
    if (engineAbsenceOf(install, ctx.engine?.state) !== before) {
      ctx.deps.events.publish({
        type: 'memory.changed',
        data: { status: buildStatus(ctx), change: null },
      });
    }
  };

/** A table's context at the start: no part, no reading, no engine. */
const newContext = (deps: PartTableDeps, hooks: PartTableHooks): TableContext => ({
  deps,
  hooks,
  parts: new Map(),
  ring: [],
  current: undefined,
  reserveMb: 0,
  loadingNow: undefined,
  engine: null,
  install: undefined,
  alert: undefined,
});

/** The table over the parts: the closures every other part of the memory service shares. */
export const makePartTable = (deps: PartTableDeps, hooks: PartTableHooks): PartTable => {
  const ctx = newContext(deps, hooks);
  return {
    get: (key) => ctx.parts.get(key),
    all: () => [...ctx.parts.values()],
    upsert: (spec, loadType = partLoadType(spec)) => {
      const part = ctx.parts.get(spec.key) ?? newTracked(ctx, spec);
      ctx.parts.set(spec.key, part);
      part.loadType = loadType;
      return part;
    },
    forget: (key) => {
      const part = ctx.parts.get(key);
      if (
        part !== undefined &&
        !part.chosen &&
        part.role !== 'llm' &&
        part.res.state === 'absent' &&
        !ctx.deps.demand.needed().has(key)
      ) {
        ctx.parts.delete(key);
      }
    },
    reading: () => ctx.current,
    engineMb: () => engineMbOf(ctx),
    engineHolds: () =>
      [...ctx.parts.values()].some(
        (part) => part.role !== 'llm' && part.res.state !== 'absent' && part.res.state !== 'failed',
      ),
    engineReady: () => ctx.engine?.state === 'ready',
    setReading: (reading) => {
      takeReading(ctx, reading);
    },
    setEngine: (engine) => {
      takeEngine(ctx, engine);
    },
    setInstall: installSetterOf(ctx),
    markExit: (by, at, lost) => {
      const needed = ctx.deps.demand.needed();
      if (lost.some((key) => needed.has(key))) {
        ctx.alert = { by, at };
      }
    },
    clearAlert: () => {
      ctx.alert = undefined;
    },
    record: (part, change) => {
      recordChange(ctx, part, change);
    },
    setPlacement: (part, placement) => {
      if (part.placement !== placement) {
        part.placement = placement;
        ctx.deps.events.publish({
          type: 'memory.changed',
          data: { status: buildStatus(ctx), change: null },
        });
      }
    },
    autoOf: (part) => autoOf(ctx, part),
    whereOf: (part) => whereOf(ctx, part),
    setRoom: (part, room) => {
      if (part.room === undefined && room === undefined) {
        return;
      }
      part.room = room;
      ctx.deps.events.publish({
        type: 'memory.changed',
        data: { status: buildStatus(ctx), change: null },
      });
    },
    recent: (key) => ctx.ring.filter((transition) => transition.key === key).slice(-PART_RING_SIZE),
    snapshot: (except) => snapshotOf(ctx, except),
    status: () => buildStatus(ctx),
  };
};

/** One part the engine holds, as its reading reports it. */
export type HeldPart = NonNullable<Reading['engine']>['held'][number];

/** The held parts of a reading by key; an engine that did not answer holds nothing as far as this reading says. */
export const heldByKey = (reading: Reading): Map<MemoryPartKey, HeldPart> =>
  new Map((reading.engine?.held ?? []).map((part) => [part.key, part]));

/**
 * A held part's place from its size and its VRAM (classic loading: what is not in VRAM is in RAM): `vram` when
 * its RAM is within `max(64 MiB, 2 %)` of nothing, `ram` when its VRAM is, else `split`. Returns the RAM figure with it.
 */
export const placeOf = (
  sizeMb: number,
  vramMb: number,
): { readonly place: MemoryPlace; readonly ramMb: number } => {
  const ramMb = Math.max(0, sizeMb - vramMb);
  const bound = Math.min(Math.max(64, sizeMb * 0.02), sizeMb / 2);
  if (ramMb <= bound) {
    return { place: 'vram', ramMb };
  }
  return { place: vramMb < bound ? 'ram' : 'split', ramMb };
};
