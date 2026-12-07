import { noRoomToLoad } from '@onart/contracts';

import { decideRoom, engineFreeMb, engineLoadMb, ramFreeMb, withRamFreed } from '../domain/room.ts';

import { ramVictims } from './part-fit.ts';

import type { RoomRequest, RoomSnapshot, RoomVerdict } from '../domain/room.ts';
import type { Lane, LaneBatch } from './lane.ts';
import type { PartTable, Tracked } from './part-table.ts';
import type {
  MemoryActResult,
  MemoryCause,
  MemoryPartKey,
  MemoryPlacement,
} from '@onart/contracts';
import { actCause } from '../domain/causes.ts';

/**
 * A load: the keys (`llm` for the studio's LLM), the placement they are to take and the cause. A part already
 * held is moved to the placement; the same placement is nothing to do.
 */
export interface LoadRequest {
  readonly keys: readonly MemoryPartKey[];
  /** Absent, each part takes the place chosen for it (`PartTable.whereOf`): its own, else its group's; the switch has no say. */
  readonly to?: MemoryPlacement;
  readonly cause: MemoryCause;
  /**
   * The LLM only (`llm.restart`): start the helper afresh where it is placed, a held one too (its server ends first,
   * so the room is judged without its own VRAM); `to` is ignored. A start already in flight is left as it is.
   */
  readonly restart?: boolean;
}

/** The table and the lane an act runs on, and what the plan reads of the jobs and the clock. */
export interface ActContext {
  readonly table: PartTable;
  readonly lane: Lane;
  /** The keys of the parts jobs use or queued jobs need now (`PartDemand.needed`). */
  readonly needed: () => ReadonlySet<MemoryPartKey>;
  /** Now, UTC ISO-8601 (the `at` of a cause the plan writes). */
  readonly now: () => string;
}

/** A refused part of an act. */
export type Refusal = MemoryActResult['refused'][number];

/** What the plan did with one part: queued something, refused it, or found nothing to do. */
type Step = { readonly refusal: Refusal } | { readonly queued: boolean };

const NOTHING: Step = { queued: false };

/** What the plan of one load shares: the table and lane, the request, and the lane batch its items join. */
interface Plan {
  readonly ctx: ActContext;
  readonly request: LoadRequest;
  readonly batch: LaneBatch;
}

/** Residency states a load skips: the part's load is already queued or running. */
const LOADING_STATES = ['loading', 'waiting'];

/** The placement a part can take: a part that computes on the CPU lives in RAM only. */
const placementFor = (
  ctx: Pick<ActContext, 'table'>,
  part: Tracked,
  to: MemoryPlacement | undefined,
): MemoryPlacement => (part.device === 'cpu' ? 'ram' : (to ?? ctx.table.whereOf(part)));

/**
 * The parts to free RAM for an `auto`-type part that does not fit: the least recently used held engine parts of
 * `auto` types, placed `auto`, that no job uses or needs, until `size + 2048` is free; `undefined` when even all of them would
 * not make it.
 */
const ramRelease = ({ ctx }: Plan, part: Tracked): readonly Tracked[] | undefined =>
  ramVictims(
    part,
    {
      parts: ctx.table.all(),
      needed: ctx.needed(),
      busy: (key) => ctx.lane.inFlight(key),
    },
    ramFreeMb(ctx.table.snapshot()),
  );

/** Releases the parts `ramRelease` chose (cause `room`). */
const releaseForRam = ({ ctx, batch }: Plan, part: Tracked, chosen: readonly Tracked[]): void => {
  const cause = actCause('room', ctx.now(), part.name);
  for (const victim of chosen) {
    ctx.lane.enqueue(batch, { key: victim.key, kind: 'release', to: 'ram', cause, offload: [] });
    ctx.table.record(victim, { to: 'unloading', place: null, cause });
  }
};

/**
 * The room as an engine load sees it: a part a job uses or a queued job needs is not for stepping aside, so the parts of one job
 * do not push each other in and out of the card.
 */
const spared = (ctx: ActContext): RoomSnapshot => {
  const needed = ctx.needed();
  const snap = ctx.table.snapshot();
  return {
    ...snap,
    ours: snap.ours.map((one) => ({ ...one, inUse: one.inUse || needed.has(one.key) })),
  };
};

/**
 * One judgement of an engine part's load on the room `view` gives. The part's own VRAM is no room it can make: its lack is what
 * is judged. A part that does not fit RAM and whose type is «Автоматично» is judged again with the RAM the least recently used
 * ones would free (`ramRelease`), and they are released only when that lets the load go.
 */
const judgeOn = (
  plan: Plan,
  part: Tracked,
  ask: Extract<RoomRequest, { kind: 'engine' }>,
  view: (ctx: ActContext) => RoomSnapshot,
): RoomVerdict => {
  const seen = view(plan.ctx);
  const snap = {
    ...seen,
    ours: seen.ours.map((one) => (one.key === part.key ? { ...one, inUse: true } : one)),
  };
  const verdict = decideRoom(ask, snap);
  if (verdict.go || ask.inRam === true || !part.auto || verdict.room.note !== 'no-ram') {
    return verdict;
  }
  const chosen = ramRelease(plan, part);
  if (chosen === undefined) {
    return verdict;
  }
  const freedMb = chosen.reduce((total, victim) => total + (victim.ramMb ?? 0), 0);
  const freed = decideRoom(ask, withRamFreed(snap, freedMb));
  if (freed.go) {
    releaseForRam(plan, part, chosen);
  }
  return freed;
};

/** The room as it stands: only the parts a job uses now are held. */
const plain = (ctx: ActContext): RoomSnapshot => ctx.table.snapshot();

/**
 * The verdict of an engine part's load. The parts a queued job needs are spared first (`spared`), so one job does not churn.
 * A refusal now fails a job when its place is fixed, so a fixed place that did not fit is judged once more on the plain room:
 * a queued job's `auto` part steps aside rather than another job fails.
 */
const judgeEngine = (
  plan: Plan,
  part: Tracked,
  to: MemoryPlacement,
  held: boolean,
): RoomVerdict => {
  const sizeMb = part.sizeMb ?? 0;
  const needMb = held ? Math.max(0, sizeMb - (part.vramMb ?? 0)) : sizeMb;
  const ask = { kind: 'engine', needMb, to, inRam: held, onCpu: part.device === 'cpu' } as const;
  const verdict = judgeOn(plan, part, ask, spared);
  if (verdict.go || to === 'auto' || verdict.room.note !== 'no-vram') {
    return verdict;
  }
  return judgeOn(plan, part, ask, plain);
};

/** One engine part's load, or its move up from RAM (`held`): the room judged part by part; a refusal keeps its room. */
const queueEngine = (plan: Plan, part: Tracked, held: boolean): Step => {
  const { ctx, request, batch } = plan;
  const to = placementFor(ctx, part, request.to);
  const verdict = judgeEngine(plan, part, to, held);
  if (!verdict.go) {
    ctx.table.setRoom(part, verdict.room);
    return {
      refusal: {
        key: part.key,
        code: 'NO_ROOM',
        room: verdict.room,
        message: noRoomToLoad(part.name),
      },
    };
  }
  const place = verdict.place ?? 'ram';
  ctx.table.setRoom(part, undefined);
  if (held && to === 'auto' && place !== 'vram') {
    // `auto` moves up only when it fits or room can be made; a part in RAM that cannot go up stays where it is
    ctx.table.setPlacement(part, to);
    return NOTHING;
  }
  part.loadTo = place;
  ctx.lane.enqueue(batch, {
    key: part.key,
    kind: 'hold',
    to: place,
    cause: request.cause,
    offload: verdict.offload,
    park: verdict.parkLlm,
    move: held,
  });
  ctx.table.setPlacement(part, to);
  return { queued: true };
};

/**
 * Where the LLM goes and what it asks of the card: the placement the request names (a restart keeps the one it has, with none
 * its group's mode), and the VRAM it needs. A restarted server ends first, so the VRAM it holds counts as free for the new one.
 */
const llmAsk = (ctx: ActContext, request: LoadRequest, part: Tracked) => {
  const restart = request.restart === true;
  const to = placementFor(ctx, part, restart ? (part.placement ?? undefined) : request.to);
  const heldMb = restart && part.res.state === 'loaded' ? (part.vramMb ?? 0) : 0;
  const needMb = Math.max(0, (part.sizeMb ?? part.vramMb ?? 0) - heldMb);
  return { restart, to, cpu: to === 'ram', needMb };
};

/**
 * The room of the helper's start and the device it takes. The start waits for its lease, behind the running job: judged as the
 * card will be then, when the parts the job uses can step aside, and a queued job's `auto` parts with them (the queue's order
 * decides: this is the call's turn, and that job moves its part back up at its own). «Авто» is never refused for VRAM: with no
 * room even then, because other programs or `vram` parts hold the card, it starts on the processor as the last resort.
 */
const llmVerdict = (
  ctx: ActContext,
  ask: ReturnType<typeof llmAsk>,
): { readonly verdict: RoomVerdict; readonly cpu: boolean } => {
  const snapshot = ctx.table.snapshot();
  const judged = (cpu: boolean): RoomVerdict =>
    decideRoom(
      { kind: 'llm', needMb: ask.needMb, device: cpu ? 'cpu' : 'gpu' },
      { ...snapshot, ours: snapshot.ours.map((one) => ({ ...one, inUse: false })) },
    );
  const verdict = judged(ask.cpu);
  return !verdict.go && ask.to === 'auto'
    ? { verdict: judged(true), cpu: true }
    : { verdict, cpu: ask.cpu };
};

/** The LLM's start or its device change: refused when its server is not ours or the room says no. */
const queueLlm = ({ ctx, request, batch }: Plan, part: Tracked): Step => {
  const llm = ctx.table.reading()?.llm ?? null;
  if (llm === null || llm.external) {
    return { refusal: { key: part.key, code: 'NO_ENGINE', message: 'the LLM server is not ours' } };
  }
  const ask = llmAsk(ctx, request, part);
  const { restart, to } = ask;
  const { verdict, cpu } = llmVerdict(ctx, ask);
  if (!verdict.go) {
    ctx.table.setRoom(part, verdict.room);
    return {
      refusal: {
        key: part.key,
        code: 'NO_ROOM',
        room: verdict.room,
        message: 'no room for the LLM',
      },
    };
  }
  ctx.table.setRoom(part, undefined);
  if (cpu && !restart && part.res.state === 'loaded' && part.res.place === 'ram') {
    // already on the processor, and the card still has no room: it stays
    ctx.table.setPlacement(part, to);
    return NOTHING;
  }
  part.loadTo = cpu ? 'ram' : 'vram';
  // the start makes no room of its own: its lease asks for it at its own turn (`MemoryService.makeRoomForLlm`)
  ctx.lane.enqueue(batch, {
    key: part.key,
    kind: 'llm-load',
    to: part.loadTo,
    cause: request.cause,
    offload: [],
    cpu,
    restart,
  });
  ctx.table.setPlacement(part, to);
  return { queued: true };
};

/**
 * A part that is not held, or a held helper that is restarted: judged, its placement set, queued; its row shows `loading`
 * (or `waiting` behind the lane).
 */
const planFresh = (plan: Plan, part: Tracked): Step => {
  const { ctx, request, batch } = plan;
  // The batch's own items count as queued: a second part of the batch waits behind the first.
  const queuedBefore = batch.items.length > 0 || ctx.lane.queued();
  const step = part.role === 'llm' ? queueLlm(plan, part) : queueEngine(plan, part, false);
  if ('refusal' in step) {
    return step;
  }
  const waits = queuedBefore;
  ctx.table.clearAlert(); // a load has started: the engine-exit alert has done its work
  // a held helper that is restarted keeps its place on the row while the new server starts
  const place = part.res.state === 'loaded' ? part.res.place : null;
  ctx.table.record(part, { to: waits ? 'waiting' : 'loading', place, cause: request.cause });
  return step;
};

/** The physical move of a held engine part to its new placement, if it is not there already. */
const moveEngine = (plan: Plan, part: Tracked): Step => {
  const { ctx, request, batch } = plan;
  const to = placementFor(ctx, part, request.to);
  if (to === 'ram' && part.res.place !== 'ram') {
    ctx.lane.enqueue(batch, {
      key: part.key,
      kind: 'offload',
      to: 'ram',
      cause: request.cause,
      offload: [],
    });
    ctx.table.record(part, { to: 'offloading', place: 'ram', cause: request.cause });
    ctx.table.setPlacement(part, to);
    return { queued: true };
  }
  if ((to === 'vram' || to === 'auto') && part.res.place !== 'vram') {
    const step = queueEngine(plan, part, true);
    if (!('refusal' in step) && 'queued' in step && step.queued) {
      ctx.table.record(part, { to: 'loading', place: part.res.place, cause: request.cause });
    }
    return step;
  }
  ctx.table.setPlacement(part, to);
  return NOTHING;
};

/** The held LLM changes device only when its placement says so (`ram` = CPU, the others the GPU): the server restarts. */
const moveLlm = (plan: Plan, part: Tracked): Step => {
  const { ctx, request } = plan;
  const to = placementFor(ctx, part, request.to);
  if ((to === 'ram') === (part.res.place === 'ram')) {
    ctx.table.setPlacement(part, to);
    return NOTHING;
  }
  const step = queueLlm(plan, part);
  if (!('refusal' in step) && step.queued) {
    ctx.table.record(part, { to: 'loading', place: part.res.place, cause: request.cause });
  }
  return step;
};

/**
 * A held part a job uses takes the placement of a load at once and is put there after the job (`restore`);
 * true when `part` is such a part. An act that waits for the GPU lane's turn calls it at once for its keys, so the row shows
 * the new placement while the job runs.
 */
export const placeIfUsed = (
  ctx: Pick<ActContext, 'table'>,
  part: Tracked,
  to: MemoryPlacement | undefined,
): boolean => {
  if (part.res.state !== 'loaded' || part.use === null) {
    return false;
  }
  ctx.table.setPlacement(part, placementFor(ctx, part, to));
  return true;
};

/**
 * A load of a part that is held is a move: a part already where the placement says is nothing to do. The physical
 * place decides, not the placement: a setting's change or an idle step leaves them apart until something settles them, and this
 * act is what settles them now. A part a job uses takes the placement at once and is put there after the job
 * (`placeIfUsed`); the others move now.
 */
const planMove = (plan: Plan, part: Tracked): Step => {
  if (placeIfUsed(plan.ctx, part, plan.request.to)) {
    return NOTHING;
  }
  return part.role === 'llm' ? moveLlm(plan, part) : moveEngine(plan, part);
};

/**
 * Judges and queues a load: a part in flight is skipped; a part held is moved to the placement; the
 * others are judged one by one on the table's reading (which includes the parts this batch queued before them) and the
 * accepted ones go on the lane.
 */
export const planLoadParts = (
  ctx: ActContext,
  request: LoadRequest,
  partOf: (key: MemoryPartKey) => Tracked,
): MemoryActResult => {
  // Every key is named before anything is queued: an unknown key throws with the lane untouched. A fixed place is judged first:
  // it has one place, and an `auto` part of the same load is judged on what it leaves.
  const isAuto = (part: Tracked): number =>
    placementFor(ctx, part, request.to) === 'auto' ? 1 : 0;
  const parts = request.keys.map(partOf).sort((a, b) => isAuto(a) - isAuto(b));
  const batch = ctx.lane.newBatch('load', request);
  const plan: Plan = { ctx, request, batch };
  const started: MemoryPartKey[] = [];
  const refused: Refusal[] = [];
  for (const part of parts) {
    // An act that only waits for the GPU lane's turn (`defer`) has queued nothing: skipping for it would leave a job's automatic
    // load, which runs on that lane ahead of the act, waiting for a part nobody loads.
    const taken = ctx.lane.inFlight(part.key) || LOADING_STATES.includes(part.res.state);
    if (taken && !ctx.lane.waitsOutside(part.key)) {
      continue;
    }
    const restarts = request.restart === true && part.role === 'llm';
    const held = part.res.state === 'loaded' && !restarts;
    const step = held ? planMove(plan, part) : planFresh(plan, part);
    if ('refusal' in step) {
      refused.push(step.refusal);
    } else if (step.queued) {
      started.push(part.key);
    }
  }
  ctx.lane.commit(batch);
  return { started, refused };
};

/** The two batches of a restore: parts back to RAM, parts back up to VRAM. */
interface Restore {
  readonly ctx: ActContext;
  readonly cause: MemoryCause;
  readonly down: LaneBatch;
  readonly up: LaneBatch;
}

/**
 * A part a restore may touch: held, needed by no job (a running one included), nothing queued for it. A part the idle step moved
 * stays where that step put it unless a job has used it since (`freed`): else every job's end would move it up, and the next
 * idle step down again.
 */
const restorable = (
  ctx: ActContext,
  part: Tracked,
  needed: ReadonlySet<MemoryPartKey>,
  freed: ReadonlySet<MemoryPartKey>,
): boolean =>
  part.role !== 'llm' &&
  part.res.state === 'loaded' &&
  !needed.has(part.key) && // a running job's parts are needed too: `use` is only as fresh as the last status read
  !ctx.lane.inFlight(part.key) &&
  (part.res.cause?.kind !== 'idle' || freed.has(part.key));

/** Puts one part back on its placement: `ram` offloads it, `vram` moves it up when it fits without moving anything. */
const restoreOne = ({ ctx, cause, down, up }: Restore, part: Tracked): void => {
  if (part.placement === 'ram' && part.res.place !== 'ram') {
    ctx.lane.enqueue(down, { key: part.key, kind: 'offload', to: 'ram', cause, offload: [] });
    ctx.table.record(part, { to: 'offloading', place: 'ram', cause });
    return;
  }
  if (part.placement !== 'vram' || part.res.place === 'vram') {
    return;
  }
  const freeMb = engineFreeMb(ctx.table.snapshot());
  const lackMb = Math.max(0, (part.sizeMb ?? 0) - (part.vramMb ?? 0));
  if (freeMb >= engineLoadMb(lackMb)) {
    const draft = {
      key: part.key,
      kind: 'hold',
      to: 'vram',
      cause,
      offload: [],
      move: true,
    } as const;
    ctx.lane.enqueue(up, draft);
    part.loadTo = 'vram';
    ctx.table.record(part, { to: 'loading', place: part.res.place, cause });
  }
};

/**
 * After the last job that needs a part (cause `restore`; `freed` are the parts it released): a part placed `ram`
 * that a job moved up goes back to RAM; a part placed `vram` that is no longer wholly in VRAM moves back up when it fits without
 * moving anything. `auto` parts stay where they are.
 */
export const restoreParts = (ctx: ActContext, freed: ReadonlySet<MemoryPartKey>): void => {
  const needed = ctx.needed();
  const restore: Restore = {
    ctx,
    cause: actCause('restore', ctx.now()),
    down: ctx.lane.newBatch('offload'),
    up: ctx.lane.newBatch('load'),
  };
  for (const part of ctx.table.all().filter((one) => restorable(ctx, one, needed, freed))) {
    restoreOne(restore, part);
  }
  ctx.lane.commit(restore.down);
  ctx.lane.commit(restore.up);
};

/**
 * Makes the VRAM a start of the helper needs outside the memory's lane (a call that brings the server up): our
 * `auto` engine parts no running job uses, a queued job's too, step to RAM, largest first and only as much as the lack (cause
 * `room`, `by` the helper), exactly as the lane's own LLM
 * load does; `vram` / `ram` parts and other programs are left. Resolves when the parts are in RAM. Called at the start's own
 * turn, so the parts a job used a moment ago are free by now. The helper's own load item, started and waiting for this lease,
 * is no rival for the room it asks; the step goes through the lane like any act, which the item left free.
 */
export const stepForHelper = async (ctx: ActContext, needMb: number): Promise<void> => {
  // inside its own load item the helper's pending size is not a rival for the room it asks
  const snapshot = ctx.table.snapshot(ctx.lane.running('llm') ? 'llm' : undefined);
  const verdict = decideRoom({ kind: 'llm', needMb, device: 'gpu' }, snapshot);
  if (!verdict.go || verdict.offload.length === 0) {
    return;
  }
  const cause = actCause('room', ctx.now(), ctx.table.get('llm')?.name ?? 'LLM');
  const batch = ctx.lane.newBatch('offload');
  for (const key of verdict.offload) {
    const part = ctx.table.get(key);
    if (part !== undefined) {
      ctx.lane.enqueue(batch, { key, kind: 'offload', to: 'ram', cause, offload: [] });
      ctx.table.record(part, { to: 'offloading', place: 'ram', cause });
    }
  }
  ctx.lane.commit(batch);
  await ctx.lane.drained();
};
