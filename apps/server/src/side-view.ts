import { AppError, otherSide } from '@onart/contracts';

import type {
  JobId,
  JobState,
  MemoryActResult,
  LlmTask,
  ModelMemory,
  QueueSpell,
  QueueStatus,
  QueueTurnProgress,
  Room,
  SideWork,
  Side,
  StudioEvent,
  TurnId,
  WorkspaceId,
} from '@onart/contracts';

/** What a view reads of the studio: whose a row is, and the live counts. Every answer is read at the moment of the call. */
export interface SideResolver {
  /** The side of a job; a job whose rows are gone counts as the session's (deny by default). */
  job(id: JobId): Side;
  /** The side of a turn, the same way. */
  turn(id: TurnId): Side;
  /** The side of a helper call: its project's; a call outside a project (a load) is the normal side's, a gone project the session's. */
  task(task: Pick<LlmTask, 'projectId'>): Side;
  /** The side of a workspace; `undefined` for one that does not exist (a purged session's: its events are denied). */
  workspace(id: WorkspaceId): Side | undefined;
  /**
   * How many jobs of `side` are in `state`: when the event `at` (an id) was published, if its counts were noted then, else now.
   */
  count(side: Side, state: JobState, at?: number): number;
  /** The fraction a running job has done, `null` when it has no steps yet. */
  progress(id: JobId): number | null;
  /** The side that used a part last; `undefined` when no job has used it since the studio started. */
  lastUse(key: string): Side | undefined;
  /** The helper calls on the lane. */
  lane(): readonly LlmTask[];
  /** The models a side's window chose; the memory tracks both sides' lists at once. */
  chosen(side: Side): ReadonlySet<string>;
}

/** One side's view of the studio: its own detail in full, the other's as one opaque row, never an id or a name. */
export interface SideView {
  /** A queue status as this side reads it; `at`: the id of the event that carries it (its counts are the ones noted then). */
  queue(status: QueueStatus, at?: number): QueueStatus;
  /** A memory status as this side reads it. */
  memory(status: ModelMemory): ModelMemory;
  /** An event as this side reads it, or `undefined` when it names the other side's workspace. */
  event(event: StudioEvent): StudioEvent | undefined;
  /** The answer of a memory act: a refusal of a part the other side used last names no model and no room. */
  act(result: MemoryActResult): MemoryActResult;
}

/** The queue's spell less the counts of `turns`; `null` when nothing of it is left. */
const spellLess = (
  spell: QueueSpell | null,
  turns: readonly QueueTurnProgress[],
): QueueSpell | null => {
  if (spell === null) {
    return null;
  }
  const less = (key: 'total' | 'done' | 'failed' | 'cancelled'): number =>
    Math.max(0, spell[key] - turns.reduce((sum, turn) => sum + turn[key], 0));
  const rest = {
    ...spell,
    total: less('total'),
    done: less('done'),
    failed: less('failed'),
    cancelled: less('cancelled'),
  };
  return rest.total === 0 ? null : rest;
};

/** The waiting states a side's jobs are counted in. */
export const WAITING_STATES: readonly JobState[] = ['queued', 'waiting_gpu', 'waiting_model'];

/** A spell's counts with no start time. */
const spellShare = (spell: QueueSpell | null): SideWork['spell'] =>
  spell === null
    ? null
    : { total: spell.total, done: spell.done, failed: spell.failed, cancelled: spell.cancelled };

/** The other side's share of the queue as one opaque row; `null` when it holds nothing. `mine` are this side's own turns. */
const otherWork = (
  r: SideResolver,
  me: Side,
  status: QueueStatus,
  mine: readonly QueueTurnProgress[],
): SideWork | null => {
  const theirs = otherSide(me);
  const runningJob = status.running !== null && r.job(status.running) === theirs;
  const calls = status.llm.filter((task) => r.task(task) === theirs);
  const waiting = WAITING_STATES.reduce((sum, state) => sum + r.count(theirs, state), 0);
  const work: SideWork = {
    running: runningJob || calls.some((task) => task.state !== 'waiting'),
    progress: runningJob && status.running !== null ? r.progress(status.running) : null,
    waiting,
    helper: calls.length,
    items: waiting + calls.length + (runningJob ? 1 : 0),
    spell: spellShare(spellLess(status.spell, mine)),
  };
  return work.running || work.waiting > 0 || work.helper > 0 ? work : null;
};

/** The queue as `me` reads it: its own running job, counts, helper calls, turns and spell; the rest in `other` (never for an agent). */
const queueOf =
  (live: SideResolver, me: Side, agent: boolean) =>
  (status: QueueStatus, at?: number): QueueStatus => {
    // the counts as they were when the event `at` was published
    const r: SideResolver = { ...live, count: (side, state) => live.count(side, state, at) };
    const theirs = otherSide(me);
    const turns = status.turns.filter((turn) => r.turn(turn.turnId) === me);
    const others = status.turns.filter((turn) => !turns.includes(turn));
    return {
      ...status,
      running: status.running !== null && r.job(status.running) === me ? status.running : null,
      queued: Math.max(0, status.queued - r.count(theirs, 'queued')),
      waitingGpu: Math.max(0, status.waitingGpu - r.count(theirs, 'waiting_gpu')),
      waitingModel: Math.max(0, status.waitingModel - r.count(theirs, 'waiting_model')),
      llm: status.llm.filter((task) => r.task(task) === me),
      // the old picture of memory names models, and a model's name tells which side used it: memory.status holds the truth
      loaded: [],
      warming: null,
      turns,
      spell: spellLess(status.spell, others),
      other: agent ? null : otherWork(r, me, status, turns),
    };
  };

/** The side a part's use belongs to; `undefined` for no use or an opaque one. */
const useSide = (r: SideResolver, use: ModelMemory['parts'][number]['use']): Side | undefined => {
  switch (use?.kind) {
    case 'job':
      return r.job(use.jobId);
    case 'llm': {
      const task = r.lane().find((one) => one.id === use.taskId);
      return task === undefined ? 'session' : r.task(task);
    }
    default:
      return undefined;
  }
};

/** A part with its name withheld: its size, role and state stay; what names the model goes. */
const withheld = (part: ModelMemory['parts'][number]): ModelMemory['parts'][number] => {
  const bare = { ...part, name: null, models: [] };
  delete bare.file;
  delete bare.room;
  delete bare.error;
  return bare;
};

/**
 * A part as `me` reads the choice in it: the models only the other side's window chose are not named, and a part held for nothing
 * but that choice (not in memory) is not listed at all (`undefined`).
 */
const ownChoice = (
  r: SideResolver,
  me: Side,
  part: ModelMemory['parts'][number],
): ModelMemory['parts'][number] | undefined => {
  const mine = r.chosen(me);
  const theirs = r.chosen(otherSide(me));
  const models = part.models.filter((model) => mine.has(model) || !theirs.has(model));
  const theirsAlone = part.models.length > 0 && models.length === 0;
  if (theirsAlone && part.state === 'absent') {
    return undefined;
  }
  return { ...part, models, chosen: part.chosen && !theirsAlone };
};

/**
 * The memory as `me` reads it: a part the other side uses reads `{ kind: 'other' }` (an agent: no use), and a part the other side
 * used last has its name withheld until this side uses it. The names are also taken out of the holders and the transitions.
 */
const memoryOf =
  (r: SideResolver, me: Side, agent: boolean) =>
  (status: ModelMemory): ModelMemory => {
    const hiddenKeys = new Set<string>();
    const hiddenNames = new Set<string>();
    const sessionWaits = agent && r.count('session', 'waiting_model') > 0;
    const parts = status.parts.flatMap((listed) => {
      const part = ownChoice(r, me, listed);
      if (part === undefined) {
        return [];
      }
      const using = useSide(r, part.use);
      const last = r.lastUse(part.key);
      const use =
        using === undefined || using === me ? part.use : agent ? null : { kind: 'other' as const };
      const base = { ...part, use, neededBy: sessionWaits ? 0 : part.neededBy };
      // a live use decides (this side using it reads it in full), else the last use: the other side's job may have noted the part since
      if ((using ?? last ?? me) === me) {
        return [base];
      }
      hiddenKeys.add(part.key);
      hiddenNames.add(part.name ?? '');
      return [withheld(base)];
    });
    const scrub = <T extends { names: string[] }>(holder: T): T => ({
      ...holder,
      names: holder.names.filter((name) => !hiddenNames.has(name)),
    });
    return {
      ...status,
      // a part's own no-room state names who holds the card: the withheld parts among them go too
      parts: parts.map((part) =>
        part.room === undefined
          ? part
          : { ...part, room: { ...part.room, holders: part.room.holders.map(scrub) } },
      ),
      transitions: status.transitions.filter((move) => !hiddenKeys.has(move.key)),
      gpu: status.gpu === null ? null : { ...status.gpu, holders: status.gpu.holders.map(scrub) },
      ram: status.ram === null ? null : { ...status.ram, holders: status.ram.holders.map(scrub) },
    };
  };

/**
 * One side's view over the resolver. `agent` is the view of an agent, always the normal side's: it never gets `other`,
 * and what the other side uses reads as no use.
 */
export const makeSideView = (r: SideResolver, me: Side, agent = false): SideView => {
  const queue = queueOf(r, me, agent);
  const memory = memoryOf(r, me, agent);
  return {
    queue,
    memory,
    act: (result) => ({
      ...result,
      refused: result.refused.map((refusal) => {
        const last = r.lastUse(refusal.key);
        return last === undefined || last === me
          ? refusal
          : {
              key: refusal.key,
              code: refusal.code,
              message: `the part is in use by the other side`,
            };
      }),
    }),
    event: (event) => {
      // a window acts on a command, no agent reads one: the command an agent sent names a stand-in where it named the session
      if (agent && event.type === 'ui.command') {
        return undefined;
      }
      if (event.type === 'queue.status' || event.type === 'memory.changed') {
        const bare = { ...event };
        delete bare.workspaceId;
        return event.type === 'queue.status'
          ? { ...bare, type: event.type, data: queue(event.data, event.id) }
          : { ...bare, type: event.type, data: memoryChange(memory, event.data) };
      }
      return event.workspaceId === undefined || r.workspace(event.workspaceId) === me
        ? event
        : undefined;
    },
  };
};

/** A `memory.changed` as the side reads it: its status viewed, and its one change dropped when it names a part whose name is withheld. */
const memoryChange = (
  view: (status: ModelMemory) => ModelMemory,
  data: Extract<StudioEvent, { type: 'memory.changed' }>['data'],
): Extract<StudioEvent, { type: 'memory.changed' }>['data'] => {
  const status = view(data.status);
  const withheldKey = status.parts.find((part) => part.key === data.change?.key)?.name === null;
  return { status, change: withheldKey ? null : data.change };
};

/** What a side may not name of the memory: the keys of the parts it reads withheld, their names and their models. */
export interface Withheld {
  readonly keys: ReadonlySet<string>;
  readonly names: ReadonlySet<string>;
  readonly models: ReadonlySet<string>;
}

/** What `view` withholds of the reading `raw`. */
export const withheldOf = (view: SideView, raw: ModelMemory): Withheld => {
  const keys = new Set(
    view
      .memory(raw)
      .parts.filter((part) => part.name === null)
      .map((part) => part.key),
  );
  const hidden = raw.parts.filter((part) => keys.has(part.key));
  return {
    keys,
    names: new Set(hidden.flatMap((part) => (part.name === null ? [] : [part.name]))),
    models: new Set(hidden.flatMap((part) => part.models)),
  };
};

/**
 * A refusal of a memory act (`system.free`, `system.load`) as the side may read it: one of a withheld part names no model and no
 * room, and the room of the rest loses the withheld parts' names. Any other error passes as it is.
 */
export const refusalFor = (error: unknown, withheld: Withheld): unknown => {
  if (!(error instanceof AppError) || error.details === undefined) {
    return error;
  }
  const { key, room, ...rest } = error.details as { key?: unknown; room?: Room };
  if (typeof key === 'string' && withheld.keys.has(key)) {
    return new AppError(error.code, 'the part is in use by the other side', {
      details: { ...rest, key },
    });
  }
  if (room === undefined) {
    return error;
  }
  const holders = room.holders.map((holder) => ({
    ...holder,
    names: holder.names.filter((name) => !withheld.names.has(name)),
  }));
  return new AppError(error.code, error.message, {
    details: { ...rest, ...(key === undefined ? {} : { key }), room: { ...room, holders } },
  });
};

/** The answer of `memory.load` / `memory.unload` as the side may read it: each refusal's room loses the withheld parts' names. */
export const actResultFor = (result: MemoryActResult, withheld: Withheld): MemoryActResult => ({
  ...result,
  refused: result.refused.map((refusal) =>
    refusal.room === undefined
      ? refusal
      : {
          ...refusal,
          room: {
            ...refusal.room,
            holders: refusal.room.holders.map((holder) => ({
              ...holder,
              names: holder.names.filter((name) => !withheld.names.has(name)),
            })),
          },
        },
  ),
});
