import {
  agentProcedure,
  agentProcedures,
  anonymousPromptsIssues,
  doorRefusal,
  USER_ONLY_PROCEDURES,
  needsWord,
  procedureEffect,
  withoutAnonymousPromptsKey,
} from '@onart/contracts';
import { z } from 'zod';

import { prepareInput } from './api-input.ts';
import { forbidden, invalidInput, invalidSchema } from './failure.ts';
import { ask, askChange, succeed } from './studio-call.ts';

import type { ApiPaths } from './api-input.ts';
import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { StudioClient } from './studio-client.ts';
import type { ContractProcedure, ProcedureEffect } from '@onart/contracts';

/** What `onart api` (and the MCP tools `api_read`, `api_change`) were asked to call. */
export interface ApiCall {
  /** Dotted, like `frames.list`. */
  readonly procedure: string;
  /** The input as the caller wrote it: path positions in any path form, file positions `@<path>`. Absent: none. */
  readonly input?: unknown;
  /** Refuses a procedure by its effect with the words to say so (an MCP tool takes only its own kind); `onart api` takes all. */
  readonly refuseEffect?: (effect: ProcedureEffect) => string | undefined;
  /** Refuse a relative path (MCP: the server has no working directory the agent knows). */
  readonly absoluteOnly?: boolean;
}

/** The input of `procedure` as JSON Schema (the input side: before defaults and transforms), without the `$schema` line and without the key of a set the user keeps to himself. */
const inputSchemaOf = (procedure: ContractProcedure): Record<string, unknown> | null => {
  if (procedure.input === undefined) {
    return null;
  }
  const schema = z.toJSONSchema(procedure.input, { io: 'input', unrepresentable: 'any' });
  return withoutAnonymousPromptsKey(
    Object.fromEntries(Object.entries(schema).filter(([key]) => key !== '$schema')),
  ) as Record<string, unknown>;
};

const unknownProcedure = (name: string): CliFailure => {
  const group = name.split('.')[0] ?? name;
  const near = agentProcedures()
    .map((procedure) => procedure.name)
    .filter((candidate) => candidate.startsWith(`${group}.`));
  return invalidInput(
    `"${name}" is not a procedure of the studio API${near.length === 0 ? '' : `; ${group} has: ${near.join(', ')}`}. "onart api --list" prints them all`,
    { procedure: name },
  );
};

/** The input to send: as given when the schema takes it, else `{}` for an omitted input of an all-optional object. */
function checked(
  procedure: ContractProcedure,
  prepared: unknown,
  given: boolean,
): { send: unknown } | CliFailure {
  const schema = procedure.input;
  if (schema === undefined) {
    return given
      ? invalidInput(`${procedure.name} takes no input`, { procedure: procedure.name })
      : { send: undefined };
  }
  // for an agent the anonymous session's set does not exist: the answer of a key nobody has, before any call
  const unknownKey = anonymousPromptsIssues(procedure.name, prepared);
  if (unknownKey !== undefined) {
    return invalidSchema(`Invalid input for ${procedure.name}`, unknownKey);
  }
  const first = schema.safeParse(prepared);
  if (first.success) {
    return { send: prepared };
  }
  if (given) {
    return invalidSchema(`Invalid input for ${procedure.name}`, first.error.issues);
  }
  const empty = schema.safeParse({});
  return empty.success
    ? { send: {} }
    : invalidSchema(`Invalid input for ${procedure.name}`, empty.error.issues);
}

/** The procedure at the dotted `name` of the typed client (a path call on the proxy). */
const reach = (client: StudioClient, name: string) =>
  name
    .split('.')
    .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], client) as (
    input: unknown,
    options: { signal: AbortSignal },
  ) => Promise<unknown>;

/**
 * `onart api <group.procedure> [--input …]`: calls any procedure of the studio API. The input is checked with the procedure's schema
 * only to refuse early (nothing is sent on a mistake); the studio validates it again. A user-only procedure is refused before the call.
 * An act with no way back (`needsWord`) is answered `CONFIRM_NEEDED` by the studio unless the run carries `--yes`. A `read` goes through `ask`; a `change` or `destroy`
 * through `askChange` (exit 6 when the answer was lost: look before repeating). The answer is checked against the output schema and
 * printed as `{ result }`.
 */
export async function apiCommand(
  ctx: StudioContext,
  io: Pick<CliEnvironment, 'cwd' | 'env'>,
  call: ApiCall,
): Promise<CliOutcome> {
  const procedure = agentProcedure(call.procedure);
  const effect = procedureEffect(call.procedure);
  if (procedure === undefined || effect === undefined) {
    return unknownProcedure(call.procedure);
  }
  const refused = doorRefusal(call.procedure, call.input);
  if (refused !== undefined) {
    return forbidden(refused, { procedure: call.procedure });
  }
  const wrongEffect = call.refuseEffect?.(effect);
  if (wrongEffect !== undefined) {
    return invalidInput(wrongEffect, { procedure: call.procedure, effect });
  }
  const paths: ApiPaths = {
    cwd: io.cwd,
    distro: io.env.WSL_DISTRO_NAME,
    absoluteOnly: call.absoluteOnly === true,
  };
  const schema = inputSchemaOf(procedure);
  const given = call.input !== undefined;
  const prepared =
    schema === null || !given ? call.input : await prepareInput(schema, call.input, paths);
  const input = checked(procedure, prepared, given);
  if ('error' in input) {
    return input;
  }
  const output = procedure.output ?? z.unknown();
  const run = (client: StudioClient, options: { signal: AbortSignal }): Promise<unknown> =>
    reach(client, call.procedure)(input.send, options);
  const result =
    effect === 'read'
      ? await ask(ctx, call.procedure, output, run)
      : await askChange(ctx, call.procedure, output, run);
  return succeed({ result: result ?? null }, `${call.procedure} (${effect}): done`);
}

/** The rows `onart api --list` prints for `filter` (a group, or one procedure); undefined filter: all of them. */
function listed(filter: string | undefined): ContractProcedure[] {
  return agentProcedures().filter(
    (procedure) =>
      filter === undefined || procedure.name === filter || procedure.name.startsWith(`${filter}.`),
  );
}

/** One row of `onart api --list`: a procedure, its effect, who may call it and its input as JSON Schema (`null`: none). */
export interface ProcedureRow {
  readonly procedure: string;
  readonly effect: ProcedureEffect | undefined;
  readonly access: 'open' | 'user-only';
  readonly reason?: string;
  /** The call has no way back: an agent asks its user and adds `--yes`. */
  readonly needsYes?: true;
  readonly input: Record<string, unknown> | null;
}

/** The rows of `filter` (a group, or one procedure; none: all of them), in contract order. `onart api --list` and `onart skill` print these. */
export function procedureRows(filter?: string): ProcedureRow[] {
  return listed(filter).map((procedure) => {
    const reason = Object.hasOwn(USER_ONLY_PROCEDURES, procedure.name)
      ? USER_ONLY_PROCEDURES[procedure.name]
      : undefined;
    return {
      procedure: procedure.name,
      effect: procedureEffect(procedure.name),
      access: reason === undefined ? 'open' : 'user-only',
      ...(reason !== undefined && { reason }),
      ...(needsWord(procedure.name, { purge: true }) && { needsYes: true as const }),
      input: inputSchemaOf(procedure),
    };
  });
}

/**
 * `onart api --list [<group | group.procedure>]`: every procedure of the studio API with its effect (`read`, `change`, `destroy`),
 * who may call it (`open`, or `user-only` with the reason) and its input as JSON Schema (`null`: none). A path position reads
 * `format: "path"` (any path form works), a file position `format: "binary"` (write `@<path>`). Needs no studio.
 */
export function apiListCommand(filter?: string): CliOutcome {
  const rows = procedureRows(filter);
  if (rows.length === 0) {
    return invalidInput(
      `"${filter ?? ''}" is neither a group nor a procedure of the studio API; the groups are ${[
        ...new Set(agentProcedures().map((procedure) => procedure.name.split('.')[0])),
      ].join(', ')}`,
      { filter },
    );
  }
  return succeed({ procedures: rows }, `${String(rows.length)} procedure(s)`);
}
