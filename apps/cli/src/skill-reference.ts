import { procedureRows } from './api-command.ts';

import type { ProcedureRow } from './api-command.ts';

/** The top-level fields of an input schema, a required one marked `*`; alternatives joined with `|`. */
function fieldsOf(schema: Record<string, unknown> | null): string {
  if (schema === null) {
    return 'no input';
  }
  const alternatives = (schema.anyOf ?? schema.oneOf) as Record<string, unknown>[] | undefined;
  if (alternatives !== undefined) {
    return alternatives.map((one) => fieldsOf(one)).join(' | ');
  }
  const properties = Object.keys(schema.properties ?? {});
  const required = new Set((schema.required as string[] | undefined) ?? []);
  return properties.length === 0
    ? 'any input'
    : properties.map((name) => (required.has(name) ? `${name}*` : name)).join(', ');
}

/** The group of a procedure: `frames` of `frames.list`. */
const groupOf = (row: ProcedureRow): string => row.procedure.split('.')[0] ?? row.procedure;

/**
 * The studio API as markdown, from the same rows as `onart api --list` (the contract and its table of effects): the procedures an
 * agent may call, grouped, one line each with its effect and its input fields (`*` = required). The user's own procedures are
 * counted, not listed. `onart api --list <group>` prints a group's full input schemas.
 */
export function procedureReference(rows: readonly ProcedureRow[] = procedureRows()): string {
  const open = rows.filter((row) => row.access === 'open');
  const groups = Map.groupBy(open, groupOf);
  const lines = [...groups].flatMap(([group, members]) => [
    `### ${group}`,
    ...members.map((row) => `- ${row.procedure} [${row.effect ?? '?'}]: ${fieldsOf(row.input)}`),
  ]);
  return [
    "## Studio API (`onart api <group.procedure> --input '<json>'`; `[read]` looks, `[change]` and `[destroy]` act)",
    `${String(rows.length - open.length)} more procedures are the user's own and are refused to agents.`,
    ...lines,
  ].join('\n');
}
