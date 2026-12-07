import { AppError } from '@onart/contracts';

import { unknownPartError } from '../domain/unknown-part.ts';
import { failureOf } from './lane.ts';
import { placeIfUsed } from './load-plan.ts';

import type { UnloadRequest } from './acts.ts';
import type { Lane } from './lane.ts';
import type { LoadRequest } from './load-plan.ts';
import type { PartTable } from './part-table.ts';
import type { GpuTurn } from './ports.ts';
import type { MemoryActResult, MemoryCause, MemoryPartKey } from '@onart/contracts';

/** What the acts at the GPU turn are built from: the table and lane they judge on, the turn, and the service's own acts. */
export interface TurnActsDeps {
  readonly table: PartTable;
  readonly lane: Lane;
  readonly turn: GpuTurn;
  /** Judges and queues a load now (`MemoryService.load`): called at the turn. */
  readonly load: (request: LoadRequest) => Promise<MemoryActResult>;
  /** Judges and queues an unload now (`MemoryService.unload`): called at the turn. */
  readonly unload: (request: UnloadRequest) => Promise<MemoryActResult>;
}

/** The loads and unloads the user or an agent asks for, each at the GPU lane's turn (`MemoryService.loadAtTurn`). */
export interface TurnActs {
  readonly load: (request: LoadRequest) => Promise<MemoryActResult>;
  readonly unload: (request: UnloadRequest) => Promise<MemoryActResult>;
  /**
   * A load a pause held, asked again on resume: it always waits for its turn outside the lane (its parts read `waiting` until it is
   * judged), also when the lane is free, so the lane's items queue before the drain picks a job. Never awaited: a refusal goes to
   * the part's row.
   */
  readonly giveBack: (request: LoadRequest) => Promise<MemoryActResult>;
}

/** One act for the turn: the parts it names, what it asks of the service, and whether its absent parts show `waiting`. */
interface TurnStep {
  readonly keys: readonly MemoryPartKey[];
  readonly cause: MemoryCause;
  /** Judges and queues the act on the service, at the turn, for the parts not cancelled meanwhile. */
  readonly ask: (keys: readonly MemoryPartKey[]) => Promise<MemoryActResult>;
  /**
   * A load: its request, so its absent parts show `waiting` while it waits for the turn and a pause can hold it for the resume.
   * An unload leaves its parts as they are.
   */
  readonly load: LoadRequest | undefined;
}

const NOTHING: MemoryActResult = { started: [], refused: [] };

/** Every key is a part the table knows; the first one it does not is refused now, with nothing queued or shown. */
const assertKnown = (table: PartTable, keys: readonly MemoryPartKey[]): void => {
  for (const key of keys) {
    if (table.get(key) === undefined) {
      throw unknownPartError(key);
    }
  }
};

/** An act that took the helper only is no engine act: the helper loads and stops as a GPU lease of its own. */
const engineKeysOf = (keys: readonly MemoryPartKey[]): MemoryPartKey[] =>
  keys.filter((key) => key !== 'llm');

/**
 * The lane's turn lasts until the act's items are done, so no job starts while the engine still moves a part. A stop of the
 * studio (`signal`) ends the wait and cancels the loads, so a shutdown is not held behind a part that is still loading.
 */
const settleOn = (
  lane: Lane,
  started: readonly MemoryPartKey[],
  signal: AbortSignal,
): Promise<void> => {
  const engineKeys = engineKeysOf(started);
  if (engineKeys.length === 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const onAbort = (): void => {
      for (const key of engineKeys) {
        lane.cancel(key);
      }
      resolve();
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    void lane.drained().then(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    });
  });
};

/** `memory.cancel` or the studio's stop took the act off: that is no error. */
const isCancelled = (error: unknown): boolean =>
  error instanceof AppError && error.code === 'CANCELLED';

/**
 * An act nobody awaits failed at its turn: its absent parts read `failed` with the error, as a load that fails later does.
 * A cancel is no failure. An unload that failed leaves its parts where they are (the next reading says so).
 */
const showLateFailure = ({ table, lane }: TurnActsDeps, step: TurnStep, error: unknown): void => {
  if (isCancelled(error) || step.load === undefined) {
    return;
  }
  for (const key of step.keys) {
    const part = table.get(key);
    if (part?.res.state === 'absent' && !lane.inFlight(key)) {
      table.record(part, { to: 'failed', place: null, cause: step.cause, error: failureOf(error) });
    }
  }
};

/**
 * Runs the step at the GPU lane's turn. With the lane free the caller waits for the service's judgement and gets it. While the
 * lane is held (`waits`) the act waits behind the running job, so the call answers `started` with its keys at once and the act
 * runs detached: a refusal at its turn goes to the part's row (`Tracked.room`), a failure to the row, and `memory.cancel` takes
 * that part off the act with no error, also while the act is being judged (the last part takes the act off the lane). `started`
 * then means taken, not begun. A pause holds a load that waits (`Lane.defer`): the act leaves the lane's queue with its parts still
 * reading `waiting`, and the memory asks it again on resume (`giveBack`).
 */
const takeTurn = (deps: TurnActsDeps, step: TurnStep, waits: boolean): Promise<MemoryActResult> => {
  const { lane, turn } = deps;
  const control = new AbortController();
  const dropped = new Set<MemoryPartKey>();
  let begun = false;
  const dropPart = (key: MemoryPartKey): void => {
    dropped.add(key);
    if (dropped.size === step.keys.length) {
      control.abort();
    }
  };
  const stopShowing =
    waits && step.load !== undefined
      ? lane.defer(step.load, {
          onCancel: dropPart,
          onHold: () => {
            control.abort();
          },
          begun: () => begun,
        })
      : () => undefined;
  const done = turn
    .run(
      async (signal) => {
        begun = true;
        // the parts read `waiting` until the act has queued them: a wait that follows them must not read `absent` as a cancel
        const result = await step.ask(step.keys.filter((key) => !dropped.has(key)));
        stopShowing();
        for (const key of result.started.filter((one) => dropped.has(one))) {
          lane.cancel(key); // cancelled while the act was judged
        }
        return { answer: result, settled: settleOn(lane, result.started, signal) };
      },
      { signal: control.signal },
    )
    .finally(stopShowing);
  if (!waits) {
    return done;
  }
  done.catch((error: unknown) => {
    showLateFailure(deps, step, error);
  });
  return Promise.resolve({ started: [...step.keys], refused: [] });
};

/**
 * A load at the turn: the parts named are judged and queued when the lane's turn comes. A held part a job uses takes its new
 * placement at once and is put there after the job (`restore`), so the act leaves it out. The helper alone is no engine act: it
 * goes straight to the service. A newer load of a part takes it off the acts a pause holds, before this one waits or is judged.
 * `held` is a load a pause held, asked again: it waits for its turn outside the lane whatever the lane does.
 */
const loadAtTurn = (
  deps: TurnActsDeps,
  request: LoadRequest,
  held = false,
): Promise<MemoryActResult> =>
  Promise.try(() => {
    const { table, turn } = deps;
    assertKnown(table, request.keys);
    if (!held && engineKeysOf(request.keys).length === 0) {
      return deps.load(request);
    }
    deps.lane.held.drop(request.keys, request.cause);
    const waits = held || turn.held();
    const afterJob = new Set<MemoryPartKey>();
    if (waits) {
      for (const part of request.keys.flatMap((key) => table.get(key) ?? [])) {
        table.setRoom(part, undefined); // an old refusal is forgotten: a new one, if any, comes with the turn
        if (placeIfUsed(deps, part, request.to)) {
          afterJob.add(part.key);
        }
      }
    }
    const step = {
      keys: request.keys,
      cause: request.cause,
      ask: (keys: readonly MemoryPartKey[]) =>
        deps.load({ ...request, keys: keys.filter((key) => !afterJob.has(key)) }),
      load: request,
    };
    return takeTurn(deps, step, waits);
  });

/**
 * An unload at the turn. A part the running job uses is refused now (`IN_USE`: judged at the turn it would be free); the
 * rest wait for the job and are unloaded after it. The helper alone is no engine act: it goes straight to the service.
 */
const unloadAtTurn = (deps: TurnActsDeps, request: UnloadRequest): Promise<MemoryActResult> =>
  Promise.try(async () => {
    const { table, turn } = deps;
    assertKnown(table, request.keys);
    deps.lane.held.drop(request.keys, request.cause); // an unload of a part takes it off the acts a pause holds
    const inUse = (key: MemoryPartKey): boolean => {
      const part = table.get(key);
      return part !== undefined && part.use !== null;
    };
    const busy = request.keys.filter(inUse);
    const free = request.keys.filter((key) => !inUse(key));
    const refused = busy.length > 0 ? await deps.unload({ ...request, keys: busy }) : NOTHING;
    const ask = (keys: readonly MemoryPartKey[]): Promise<MemoryActResult> =>
      deps.unload({ ...request, keys });
    let result = NOTHING;
    if (engineKeysOf(free).length > 0) {
      result = await takeTurn(
        deps,
        { keys: free, cause: request.cause, ask, load: undefined },
        turn.held(),
      );
    } else if (free.length > 0) {
      result = await ask(free);
    }
    return {
      started: [...refused.started, ...result.started],
      refused: [...refused.refused, ...result.refused],
    };
  });

/** The explicit acts of the memory service at the GPU lane's turn (see `MemoryService.loadAtTurn`). */
export const makeTurnActs = (deps: TurnActsDeps): TurnActs => ({
  load: (request) => loadAtTurn(deps, request),
  unload: (request) => unloadAtTurn(deps, request),
  giveBack: (request) => loadAtTurn(deps, request, true),
});
