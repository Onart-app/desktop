import { agentProcedure, EXIT_CODES } from '@onart/contracts';

import { procedureRows } from './api-command.ts';

import type { ProcedureRow } from './api-command.ts';

type Schema = Record<string, unknown>;

/** How deep a compact type goes before it reads `{…}`. */
const COMPACT_DEPTH = 2;
/** The longest line of a group's listing; a longer input ends with `…` (`onart api <group.procedure> --help` has it whole). */
const LINE_MAX = 220;

const isSchema = (value: unknown): value is Schema => typeof value === 'object' && value !== null;

/** A key in a TS-like object: plain when it is a word. */
const keyOf = (name: string): string =>
  /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);

/** A schema node with its `$ref` followed (`#/$defs/<name>`, or `#` for the root). */
function followed(node: Schema, root: Schema): Schema {
  const ref = node.$ref;
  if (typeof ref !== 'string') {
    return node;
  }
  const defs = isSchema(root.$defs) ? root.$defs : {};
  const target = ref === '#' ? root : defs[ref.replace(/^#\/\$defs\//, '')];
  return isSchema(target) ? target : node;
}

/** The members of an `anyOf` / `oneOf`, when the schema has them. */
const alternativesOf = (schema: Schema): Schema[] | undefined => {
  const list = schema.anyOf ?? schema.oneOf;
  return Array.isArray(list) ? list.filter(isSchema) : undefined;
};

/** The properties of an object schema as `[name, schema, required]`. */
const propertiesOf = (schema: Schema): [string, Schema, boolean][] => {
  const required = new Set(Array.isArray(schema.required) ? (schema.required as string[]) : []);
  const properties = isSchema(schema.properties) ? schema.properties : {};
  return Object.entries(properties).map(([name, one]) => [
    name,
    isSchema(one) ? one : {},
    required.has(name),
  ]);
};

/**
 * A JSON Schema as the TypeScript-like form an agent reads at a glance: `{ projectId: string, vote?: 'like' | 'dislike' }`. A path
 * position reads `path` (any path form works), a file position `file` (write `@<path>`); below `depth` an object reads `{…}`.
 */
function compactType(node: Schema, depth = COMPACT_DEPTH, root: Schema = node): string {
  const schema = followed(node, root);
  const alternatives = alternativesOf(schema);
  if (alternatives !== undefined) {
    return [...new Set(alternatives.map((one) => compactType(one, depth, root)))].join(' | ');
  }
  const literal = literalType(schema);
  if (literal !== undefined) {
    return literal;
  }
  if (SCALARS.has(String(schema.type))) {
    return scalarType(schema);
  }
  if (schema.type === 'array') {
    return `${isSchema(schema.items) ? wrapped(compactType(schema.items, depth, root)) : 'any'}[]`;
  }
  return schema.type === 'object' ? objectType(schema, depth, root) : 'any';
}

/** The JSON Schema types that read as one word. */
const SCALARS: ReadonlySet<string> = new Set(['string', 'integer', 'number', 'boolean', 'null']);

/** A constant or an enum as the literals it allows: `"like" | "dislike"`; none for any other schema. */
function literalType(schema: Schema): string | undefined {
  if ('const' in schema) {
    return JSON.stringify(schema.const);
  }
  return Array.isArray(schema.enum)
    ? schema.enum.map((one) => JSON.stringify(one)).join(' | ')
    : undefined;
}

/** `string` (`path` and `file` for the two formats the CLI reads specially), `number`, `boolean`, `null`. */
function scalarType(schema: Schema): string {
  if (schema.type === 'string') {
    return { path: 'path', binary: 'file' }[String(schema.format)] ?? 'string';
  }
  return schema.type === 'integer' ? 'number' : String(schema.type);
}

/** A union inside an array reads `(a | b)[]`. */
const wrapped = (type: string): string => (type.includes(' | ') ? `(${type})` : type);

function objectType(schema: Schema, depth: number, root: Schema): string {
  const properties = propertiesOf(schema);
  if (properties.length === 0) {
    return isSchema(schema.additionalProperties)
      ? `Record<string, ${compactType(schema.additionalProperties, depth, root)}>`
      : '{}';
  }
  if (depth <= 0) {
    return '{…}';
  }
  const fields = properties.map(
    ([name, one, required]) =>
      `${keyOf(name)}${required ? '' : '?'}: ${compactType(one, depth - 1, root)}`,
  );
  return `{ ${fields.join(', ')} }`;
}

/** The procedures an agent may call, grouped. */
const openRows = (): ProcedureRow[] => procedureRows().filter((row) => row.access === 'open');

const groupOf = (row: ProcedureRow): string => row.procedure.split('.')[0] ?? row.procedure;

const cut = (line: string): string =>
  line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line;

/** `onart api`: the groups with their counts, at most 600 bytes. */
export function groupsText(): string {
  const counts = new Map<string, number>();
  for (const row of openRows()) {
    counts.set(groupOf(row), (counts.get(groupOf(row)) ?? 0) + 1);
  }
  const groups = [...counts].map(([name, count]) => `${name} ${String(count)}`).join(', ');
  return [
    "onart api <group.procedure> ['<json>']: any procedure of the studio API; --list prints them all as JSON.",
    `Groups: ${groups}.`,
    'Next: onart api <group>',
    '',
  ].join('\n');
}

/** `onart api <group>`: a line per procedure — name, effect, input. */
function groupText(group: string): string {
  const rows = openRows().filter((row) => groupOf(row) === group);
  return [
    ...rows.map((row) =>
      cut(
        `${row.procedure}  ${row.effect ?? '?'}  ${row.input === null ? '-' : compactType(row.input)}`,
      ),
    ),
    'Next: onart api <group.procedure> --help',
    '',
  ].join('\n');
}

/** `onart api <group.procedure> --help`: the input whole, each field with its note. */
function procedureText(row: ProcedureRow): string {
  const input = row.input;
  const fields =
    input === null
      ? []
      : propertiesOf(input).flatMap(([name, one, required]) => {
          const note = typeof one.description === 'string' ? ` — ${one.description}` : '';
          const fallback = 'default' in one ? ` (default ${JSON.stringify(one.default)})` : '';
          return note === '' && fallback === ''
            ? []
            : [
                `  ${keyOf(name)}${required ? '' : '?'}: ${compactType(one, 3, input)}${fallback}${note}`,
              ];
        });
  return [
    `${row.procedure}  ${row.effect ?? '?'}`,
    input === null ? 'Input: none' : `Input: ${compactType(input, 3)}`,
    ...(fields.length > 0 ? ['Notes:', ...fields] : []),
    `Call: onart api ${row.procedure}${input === null ? '' : " '<json>'"}`,
    '',
  ].join('\n');
}

/** The options of `onart api` that take a value, so the word after them is not a positional. */
const VALUE_OPTIONS = new Set(['--input', '--author', '--timeout']);

/** The words of `args` that are neither options nor an option's value. */
function positionalsOf(args: readonly string[]): string[] {
  const words: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index] ?? '';
    if (word.startsWith('-')) {
      if (VALUE_OPTIONS.has(word)) {
        index += 1;
      }
    } else {
      words.push(word);
    }
  }
  return words;
}

/**
 * The layers of `onart api`, as text, when `argv` asks for one: bare (the groups), a group (its procedures), a procedure with
 * `--help` (its input). Anything else — a call, `--list`, a word that names nothing — is the command's own and answers `undefined`.
 * Needs no studio.
 */
export function apiHelpFor(
  argv: readonly string[],
): { exitCode: typeof EXIT_CODES.ok; text: string } | undefined {
  if (argv[0] !== 'api') {
    return undefined;
  }
  const rest = argv.slice(1);
  if (rest.includes('--list')) {
    return undefined;
  }
  const wantsHelp = rest.includes('--help') || rest.includes('-h');
  const [word, ...more] = positionalsOf(rest);
  const reply = (text: string) => ({ exitCode: EXIT_CODES.ok, text });
  if (word === undefined) {
    return reply(groupsText());
  }
  const row = agentProcedure(word) === undefined ? undefined : procedureRows(word)[0];
  if (row !== undefined) {
    return wantsHelp ? reply(procedureText(row)) : undefined;
  }
  return more.length === 0 && openRows().some((one) => groupOf(one) === word)
    ? reply(groupText(word))
    : undefined;
}

/**
 * The type a procedure's input holds at `path`, in the compact form (`boolean`, `number`, `"studio" | "local"`), or none when the
 * procedure or the path is not there. `settings set` tells an agent what a key takes with it.
 */
export function inputTypeAt(procedure: string, path: readonly string[]): string | undefined {
  const root = procedureRows(procedure)[0]?.input;
  if (root === null || root === undefined) {
    return undefined;
  }
  let node: Schema = root;
  for (const part of path) {
    const next = propertiesOf(followed(node, root)).find(([name]) => name === part);
    if (next === undefined) {
      return undefined;
    }
    node = next[1];
  }
  return compactType(node, 1, root);
}
