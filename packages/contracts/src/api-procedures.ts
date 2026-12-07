import { hiddenFromAgents } from './agent-view.ts';
import { apiContract } from './api.ts';

import type { z } from 'zod';

/** One procedure of `apiContract`: its dotted name and the schemas of its input and output. */
export interface ContractProcedure {
  /** Dotted, like `frames.list`; `events` has no group. */
  readonly name: string;
  /** The input's schema; undefined for a procedure that takes none. */
  readonly input: z.ZodType | undefined;
  /** The output's schema; undefined when the contract declares none. */
  readonly output: z.ZodType | undefined;
}

const isLeaf = (item: unknown): item is { '~orpc': Record<string, unknown> } =>
  typeof item === 'object' && item !== null && '~orpc' in item;

const schemaOf = (value: unknown): z.ZodType | undefined =>
  value === undefined ? undefined : (value as z.ZodType);

/** The procedures under `tree`, depth first, named from `prefix`. */
const collect = (tree: object, prefix: string): ContractProcedure[] =>
  Object.entries(tree).flatMap(([key, child]: [string, unknown]) => {
    const name = prefix === '' ? key : `${prefix}.${key}`;
    if (isLeaf(child)) {
      return [
        {
          name,
          input: schemaOf(child['~orpc'].inputSchema),
          output: schemaOf(child['~orpc'].outputSchema),
        },
      ];
    }
    return typeof child === 'object' && child !== null ? collect(child, name) : [];
  });

let all: readonly ContractProcedure[] | undefined;

/** Every procedure of the API contract with its schemas, in contract order. */
export const contractProcedures = (): readonly ContractProcedure[] =>
  (all ??= collect(apiContract, ''));

/** The procedures an agent may know: every one of {@link contractProcedures} but the groups of `hiddenFromAgents`. */
export const agentProcedures = (): readonly ContractProcedure[] =>
  contractProcedures().filter((procedure) => !hiddenFromAgents(procedure.name));

/** The procedure called `name` (dotted) as an agent sees the contract: undefined when it has none, or a hidden one. */
export const agentProcedure = (name: string): ContractProcedure | undefined =>
  agentProcedures().find((procedure) => procedure.name === name);

/** The procedure called `name` (dotted), or undefined when the contract has none. */
export const contractProcedure = (name: string): ContractProcedure | undefined =>
  contractProcedures().find((procedure) => procedure.name === name);
