import { setTimeout as sleep } from 'node:timers/promises';

import {
  CLI_ERROR_CODES,
  ERROR_CODES,
  EXIT_CODES,
  exitCodeForError,
  MemoryActResultSchema,
  MemoryLoadInputSchema,
  MemoryStatusInputSchema,
  MemoryUnloadInputSchema,
  ModelMemorySchema,
  noRoomToLoad,
  partName,
  PAUSED_REASON,
} from '@onart/contracts';

import { invalidInput, invalidSchema, studioAnswered } from './failure.ts';
import { ask, askChange, askPoll, succeed } from './studio-call.ts';
import { withRetries } from './wait.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { WaitSettings } from './wait.ts';
import type {
  EngineAbsence,
  ErrorCode,
  MemoryActResult,
  MemoryLoadInput,
  MemoryPart,
  MemoryPartKey,
  MemoryUnloadInput,
  ModelMemory,
  RoomHolder,
} from '@onart/contracts';

/**
 * The options of `onart load`, `onart unload` and `onart memory`, as the CLI and the MCP `studio` tool both name them. A load takes
 * exactly one target (`model` with an optional `role`, `llm`, `postprocess`, or `chosen`); an unload takes `model`, `llm` or
 * `all`. `to` is the place: `vram` / `ram` for a load, `ram` (move) for an unload.
 */
export interface MemoryFlags {
  readonly model?: string | undefined;
  readonly role?: string | undefined;
  readonly llm?: boolean | undefined;
  readonly postprocess?: string | undefined;
  /** Every chosen part not in memory (`onart load --chosen`, MCP load `all`). */
  readonly chosen?: boolean | undefined;
  /** Every engine part and the LLM (`onart unload --all`, MCP unload `all`). */
  readonly all?: boolean | undefined;
  readonly to?: string | undefined;
}

/** The studio's refusal codes of one part in an act (`MemoryActResult.refused`) and the error each one is. */
const REFUSED_CODE: Readonly<Record<MemoryActResult['refused'][number]['code'], ErrorCode>> = {
  NO_ROOM: ERROR_CODES.GPU_BUSY,
  IN_USE: ERROR_CODES.CONFLICT,
  MODEL_FILES: ERROR_CODES.NOT_FOUND,
  NO_ENGINE: ERROR_CODES.ENGINE_UNAVAILABLE,
};

/** The one target a load names, or a refusal that says which options to give. */
function loadTargets(flags: MemoryFlags): unknown[] | CliFailure {
  if (flags.role !== undefined && flags.model === undefined) {
    return invalidInput('--role names one part of a model: give the model too');
  }
  const targets: unknown[] = [];
  if (flags.model !== undefined) {
    targets.push({ model: flags.model, role: flags.role });
  }
  if (flags.llm === true) {
    targets.push({ llm: true });
  }
  if (flags.postprocess !== undefined) {
    targets.push({ postprocess: flags.postprocess });
  }
  if (flags.chosen === true) {
    targets.push({ chosen: true });
  }
  return targets.length === 1
    ? targets
    : invalidInput('a load names exactly one of: a model, --llm, --pp <procedure>, --chosen');
}

/**
 * The input of `memory.load` for these options, checked against the contract: a refusal (exit 1) when the target is not
 * exactly one or the place is not `vram` / `ram`.
 */
function loadInput(flags: MemoryFlags): MemoryLoadInput | CliFailure {
  const targets = loadTargets(flags);
  if (!Array.isArray(targets)) {
    return targets;
  }
  const parsed = MemoryLoadInputSchema.safeParse({ targets, to: flags.to });
  return parsed.success ? parsed.data : invalidSchema('Invalid load', parsed.error.issues);
}

/**
 * The input of `memory.unload` for these options: `all` unloads every engine part and the LLM, otherwise exactly one
 * model or `--llm`; `to` `ram` moves the parts to RAM instead of out of memory.
 */
function unloadInput(flags: MemoryFlags): MemoryUnloadInput | CliFailure {
  const named = [
    flags.model === undefined ? undefined : { model: flags.model },
    flags.llm === true ? { llm: true } : undefined,
  ].filter((one) => one !== undefined);
  if (flags.all === true && named.length > 0) {
    return invalidInput('unload --all takes no model and no --llm');
  }
  if (flags.all !== true && named.length !== 1) {
    return invalidInput('an unload names exactly one of: a model, --llm, --all');
  }
  const parsed = MemoryUnloadInputSchema.safeParse({
    targets: flags.all === true ? 'all' : named,
    to: flags.to,
  });
  return parsed.success ? parsed.data : invalidSchema('Invalid unload', parsed.error.issues);
}

/** The refused parts of an act as one human suffix (`; 2 refused: …`), empty when none was refused. */
function refusedNote(act: MemoryActResult): string {
  return act.refused.length === 0
    ? ''
    : `; ${String(act.refused.length)} refused: ${act.refused.map((row) => row.message).join('; ')}`;
}

/** What the errors contract says a refusal's code holds in `details`: the `room` of a `no-room`, the reason of an `in-use`. */
function refusalReason(row: MemoryActResult['refused'][number]): Record<string, unknown> {
  if (row.code === 'NO_ROOM') {
    return { reason: 'no-room', room: row.room };
  }
  return row.code === 'IN_USE' ? { reason: 'in-use' } : {};
}

/**
 * The outcome of an act: a refusal of every part is the failure its code names (exit by class; the first part's code
 * decides it, and `details` carries what the contract says that code holds: the `room` of a `no-room`, the `in-use`
 * reason); anything started (even with some refusals) is a success whose result is the act itself.
 */
function actOutcome(act: MemoryActResult, verb: string): CliOutcome {
  const [first] = act.refused;
  if (act.started.length === 0 && first !== undefined) {
    const code = REFUSED_CODE[first.code];
    return studioAnswered(exitCodeForError(code), {
      code,
      message: act.refused.map((row) => row.message).join('; '),
      details: { ...refusalReason(first), refused: act.refused },
    });
  }
  return succeed(
    act,
    act.started.length === 0
      ? `nothing to ${verb}${refusedNote(act)}`
      : `${verb}: ${String(act.started.length)} part(s) started${refusedNote(act)}`,
  );
}

/** The words of a part's state for the human line. */
const partLine = (part: MemoryPart | undefined): string =>
  part === undefined ? 'gone (cancelled)' : `${partName(part)}: ${part.state}`;

/** A part an engine stop left absent (cause `engine-exit`, L7): the engine is gone, not a cancel (exit 2, `cause.by` named). */
function engineLost(found: readonly (MemoryPart | undefined)[]): CliFailure | undefined {
  const lost = found.find((part) => part?.cause?.kind === 'engine-exit');
  if (lost === undefined) {
    return undefined;
  }
  return {
    exitCode: EXIT_CODES.jobFailed,
    error: {
      code: ERROR_CODES.ENGINE_UNAVAILABLE,
      message: `${partName(lost)} was not loaded: the engine stopped (${lost.cause?.by ?? 'unknown'}); see onart memory`,
      details: { parts: found },
    },
  };
}

/** The exit 2 failure of the first failed part of a wait (`verb`: what it failed to do); undefined while none failed. */
function failedPart(
  found: readonly (MemoryPart | undefined)[],
  verb: string,
): CliFailure | undefined {
  const failed = found.find((part) => part?.state === 'failed');
  return failed === undefined
    ? undefined
    : {
        exitCode: EXIT_CODES.jobFailed,
        error: {
          code: ERROR_CODES.ENGINE_FAILED,
          message: `${partName(failed)} failed to ${verb}${failed.error === undefined ? '' : `: ${failed.error.message}`}`,
          details: { parts: found },
        },
      };
}

/**
 * A part back at `absent` with its room on the row: its load was answered `started` while a job held the lane and refused at
 * its turn. It is the no-room refusal the act would have answered, not a cancel (exit 2, `GPU_BUSY`).
 */
function refusedAtTurn(found: readonly (MemoryPart | undefined)[]): CliFailure | undefined {
  const refused = found.find((part) => part?.state === 'absent' && part.room !== undefined);
  return refused?.room === undefined
    ? undefined
    : {
        exitCode: exitCodeForError(ERROR_CODES.GPU_BUSY),
        error: {
          code: ERROR_CODES.GPU_BUSY,
          message: noRoomToLoad(partName(refused)),
          details: { reason: 'no-room', room: refused.room, parts: found },
        },
      };
}

/** The failure that ends a wait whose parts did not all load: a failed part (exit 2), one gone (exit 5); undefined while they go on. */
function endedFailure(found: readonly (MemoryPart | undefined)[]): CliFailure | undefined {
  const failed = failedPart(found, 'load');
  if (failed !== undefined) {
    return failed;
  }
  const lost = engineLost(found);
  if (lost !== undefined) {
    return lost;
  }
  const refused = refusedAtTurn(found);
  if (refused !== undefined) {
    return refused;
  }
  if (found.some((part) => part?.state === 'absent' && part.cause?.kind === 'pause')) {
    // the paused queue took the parts not begun off; the one its node was reading stays held: a press (or the job's own load) brings the rest back
    return {
      exitCode: EXIT_CODES.cancelled,
      error: {
        code: ERROR_CODES.CANCELLED,
        message:
          'A load was taken off by a pause before every part was in memory: load again once the queue is resumed',
        details: { reason: PAUSED_REASON, parts: found },
      },
    };
  }
  if (found.some((part) => part === undefined || part.state === 'absent')) {
    return {
      exitCode: EXIT_CODES.cancelled,
      error: {
        code: ERROR_CODES.CANCELLED,
        message: 'A load was cancelled before its part was in memory',
        details: { parts: found },
      },
    };
  }
  return undefined;
}

/** Logs each part's line on stderr when it changed since the last poll. */
function logParts(
  ctx: StudioContext,
  found: readonly (MemoryPart | undefined)[],
  seen: Map<string, string>,
): void {
  for (const part of found) {
    const line = partLine(part);
    if (part !== undefined && seen.get(part.key) !== line) {
      seen.set(part.key, line);
      ctx.log(line);
    }
  }
}

/** The exit 3 failure of a wait that ran out; the loads keep going. */
const timedOut = (
  settings: WaitSettings,
  found: readonly (MemoryPart | undefined)[],
): CliFailure => ({
  exitCode: EXIT_CODES.waitTimedOut,
  error: {
    code: CLI_ERROR_CODES.WAIT_TIMED_OUT,
    message: `Gave up waiting after ${String(Math.round(settings.timeoutMs / 1000))} s; the loads keep going (onart memory)`,
    details: { parts: found },
  },
});

/** What a wait follows the parts to: `loaded` (a load), out of memory (an unload), or held in RAM (an unload `--to ram`; the helper ends out of memory). */
type Goal = 'loaded' | 'gone' | 'in-ram';

/** True when `part` has reached the goal (a part that left the table has left memory). */
function reached(goal: Goal, part: MemoryPart | undefined): boolean {
  switch (goal) {
    case 'loaded':
      return part?.state === 'loaded';
    case 'gone':
      return part === undefined || part.state === 'absent';
    case 'in-ram':
      // the helper is never held in RAM by an unload: its server stops (`absent`), as for `gone`
      return part?.role === 'llm'
        ? part.state === 'absent'
        : part?.state === 'loaded' && part.place === 'ram';
  }
}

/** The failure that ends a wait: a load that did not land (`endedFailure`); an unload or a move only fails with its part. */
function failureOf(goal: Goal, found: readonly (MemoryPart | undefined)[]): CliFailure | undefined {
  if (goal === 'loaded') {
    return endedFailure(found);
  }
  return failedPart(found, 'leave VRAM');
}

/**
 * Follows the started parts through `memory.status` until each has reached the goal: a failed part (or, for a load, one gone)
 * ends it with its failure, the wait ends with exit 3 at `timeoutMs`.
 */
async function followParts(
  ctx: StudioContext,
  keys: readonly MemoryPartKey[],
  settings: WaitSettings,
  goal: Goal = 'loaded',
): Promise<{ failure: CliFailure } | { parts: MemoryPart[] }> {
  const deadline = Date.now() + settings.timeoutMs;
  const seen = new Map<string, string>();
  const retry = { pollMs: settings.pollMs, ...(ctx.signal && { signal: ctx.signal }) };
  for (;;) {
    const status = await withRetries(retry, () =>
      askPoll(ctx, 'memory.status', ModelMemorySchema, (client, options) =>
        client.memory.status({}, options),
      ),
    );
    const found = keys.map((key) => status.parts.find((part) => part.key === key));
    logParts(ctx, found, seen);
    const ended = failureOf(goal, found);
    if (ended !== undefined) {
      return { failure: ended };
    }
    if (found.every((part) => reached(goal, part))) {
      return { parts: found.filter((part): part is MemoryPart => part !== undefined) };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return { failure: timedOut(settings, found) };
    }
    await sleep(
      Math.min(settings.pollMs, remaining),
      undefined,
      ctx.signal ? { signal: ctx.signal } : {},
    );
  }
}

/** Why there is no engine to start, in the words of the human line (the status's `engine.absent`). */
const ABSENCE_WORDS: Readonly<Record<EngineAbsence, string>> = {
  'not-installed': 'not installed',
  installing: 'being installed',
  failed: 'the install failed',
};

/** One holder of the VRAM or the RAM as the human line says it: who, how much, and the programs' names when there are any. */
const holderWords = (holder: RoomHolder): string =>
  `${holder.who} ${String(holder.mb)} MB${holder.names.length > 0 ? ` (${holder.names.join(', ')})` : ''}`;

/**
 * Who holds the RAM, in the words of the human line: the studio's own processes (with the share our models account for, when the
 * process table gave the figure) and the other programs; `undefined` without a RAM reading.
 */
function ramNote(ram: ModelMemory['ram']): string | undefined {
  if (ram === null) {
    return undefined;
  }
  const models =
    ram.oursFrom === 'processes' && ram.modelsMb > 0 ? ` (models ${String(ram.modelsMb)} MB)` : '';
  const others = ram.holders.find((holder) => holder.who === 'others');
  const names =
    others === undefined || others.names.length === 0 ? '' : ` (${others.names.join(', ')})`;
  return `RAM held by ours ${String(ram.onartMb)} MB${models}, others ${String(ram.othersMb)} MB${names}`;
}

/**
 * The human line's tail: who holds the RAM and the VRAM (`ram` and `gpu.holders`, with the programs' names) and why there is no
 * engine, when either is so.
 */
function heldNote(status: ModelMemory): string {
  const holders = (status.gpu?.holders ?? []).map(holderWords);
  const absent = status.engine?.absent ?? null;
  const ram = ramNote(status.ram);
  return [
    ...(ram === undefined ? [] : [ram]),
    ...(holders.length === 0 ? [] : [`VRAM held by ${holders.join(', ')}`]),
    ...(absent === null ? [] : [`no engine to start: ${ABSENCE_WORDS[absent]}`]),
  ]
    .map((part) => `; ${part}`)
    .join('');
}

/**
 * `onart memory [--model id | --installed]`: the models in memory, `memory.status` as it is: every chosen part with its place and state, the
 * GPU and RAM figures, who holds the VRAM, why there is no engine to start (when there is none) and the last transitions. `--installed` is
 * the parts of every installed model, chosen or not (a read: it chooses nothing).
 */
export async function memoryCommand(
  ctx: StudioContext,
  flags: { readonly model?: string | undefined; readonly installed?: boolean | undefined },
): Promise<CliOutcome> {
  const input = MemoryStatusInputSchema.safeParse(
    flags.installed === true
      ? { peek: 'installed' }
      : flags.model === undefined
        ? {}
        : { models: [flags.model] },
  );
  if (!input.success) {
    return invalidSchema('Invalid filter', input.error.issues);
  }
  const status = await ask(ctx, 'memory.status', ModelMemorySchema, (client, options) =>
    client.memory.status(input.data, options),
  );
  const loaded = status.parts.filter((part) => part.state === 'loaded').length;
  const gpu = status.gpu === null ? 'no GPU reading' : `${String(status.gpu.freeMb)} MB VRAM free`;
  return succeed(status, `${String(loaded)} part(s) in memory; ${gpu}${heldNote(status)}`);
}

/**
 * What a load or an unload prints: the act itself, or — with `wait` — the act and the parts followed to `goal` (`say` words
 * them for the human line). A refused act, an act that started nothing and a failed wait end as they are.
 */
async function followAct(
  ctx: StudioContext,
  act: MemoryActResult,
  verb: string,
  follow: {
    readonly wait: WaitSettings | undefined;
    readonly goal: Goal;
    readonly say: (parts: readonly MemoryPart[]) => string;
  },
): Promise<CliOutcome> {
  const outcome = actOutcome(act, verb);
  if (!('result' in outcome) || follow.wait === undefined || act.started.length === 0) {
    return outcome;
  }
  const followed = await followParts(ctx, act.started, follow.wait, follow.goal);
  if ('failure' in followed) {
    return followed.failure;
  }
  return succeed(
    { ...act, parts: followed.parts },
    `${follow.say(followed.parts)}${refusedNote(act)}`,
  );
}

/**
 * `onart load <model> | --llm | --pp <procedure> | --chosen [--role r] [--to vram|ram|auto] [--wait]` (`memory.load`): prints the act. Without
 * `--to` each part goes where it is meant to (its `where`: `auto`, `vram` or `ram`, independent of the group's auto-load switch). With
 * `wait` it follows the started parts until they are loaded and prints them as `parts`.
 * @throws {CliAbort} when a studio call fails.
 */
export async function loadCommand(
  ctx: StudioContext,
  flags: MemoryFlags,
  wait?: WaitSettings,
): Promise<CliOutcome> {
  const input = loadInput(flags);
  if ('error' in input) {
    return input;
  }
  const act = await askChange(ctx, 'memory.load', MemoryActResultSchema, (client, options) =>
    client.memory.load(input, options),
  );
  return followAct(ctx, act, 'load', {
    wait,
    goal: 'loaded',
    say: (parts) =>
      `loaded ${parts.map((part) => `${partName(part)} (${part.place ?? 'nowhere'})`).join(', ')}`,
  });
}

/**
 * `onart unload <model> | --llm | --all [--to ram] [--wait]` (`memory.unload`): prints the act. A part in use is refused (`IN_USE`, exit
 * 1); a part queued jobs need is unloaded and those jobs wait for it. With `wait` it follows the started parts until each
 * has left memory (or sits in RAM, with `--to ram`) and prints them as `parts`.
 * @throws {CliAbort} when a studio call fails.
 */
export async function unloadCommand(
  ctx: StudioContext,
  flags: MemoryFlags,
  wait?: WaitSettings,
): Promise<CliOutcome> {
  const input = unloadInput(flags);
  if ('error' in input) {
    return input;
  }
  const act = await askChange(ctx, 'memory.unload', MemoryActResultSchema, (client, options) =>
    client.memory.unload(input, options),
  );
  const toRam = input.to === 'ram';
  return followAct(ctx, act, 'unload', {
    wait,
    goal: toRam ? 'in-ram' : 'gone',
    say: () => `${toRam ? 'moved to RAM' : 'unloaded'} ${String(act.started.length)} part(s)`,
  });
}
