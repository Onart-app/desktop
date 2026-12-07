import { agentProcedures, ID_PREFIXES } from '@onart/contracts';

import { toToolResult } from '../mcp/result.ts';
import { testTool } from '../mcp/testing/tool-context.ts';
import { appError, fakeStudio, studioRoutes } from './fake-studio.ts';

import type { ToolDefinition } from '../mcp/tool-context.ts';
import type { ContractProcedure } from '@onart/contracts';
import type { CallToolResult } from '@modelcontextprotocol/server';
import type { z } from 'zod';

/** What the sampler reads of a Zod node: its kind and the parts that kind has. */
interface Def {
  readonly type: string;
  readonly [part: string]: unknown;
}

const defOf = (schema: z.ZodType): Def => (schema as unknown as { _zod: { def: Def } })._zod.def;
const nodes = (value: unknown): z.ZodType[] => (Array.isArray(value) ? (value as z.ZodType[]) : []);
const node = (value: unknown): z.ZodType => value as z.ZodType;

/** How deep a sample goes before a recursive shape stops. */
const MAX_DEPTH = 6;

/** The marker every folder a sample names carries, so a scan finds the one a command let through. */
export const POISON = 'Poison';

/** The procedures whose paths are a picture's: a path there is the answer, not a leak. */
const PICTURE_PATHS: ReadonlySet<string> = new Set([
  'frames.reveal',
  'frames.dragFile',
  'frames.areas',
]);

/** Whether a field of this name holds a place on the PC. */
const PATH_KEY = /(^|[a-z])(path|folder|root|dir|directory|cwd|location|home|win|wsl)$/i;

/** The strings a leaf is tried with, in order: the first its schema takes is the sample. */
const GENERIC_STRINGS: readonly string[] = [
  'demo',
  ...Object.values(ID_PREFIXES).map((prefix) => `${prefix}_0123456789`),
  '2026-01-01T00:00:00.000Z',
  '2026-01-01',
  'http://127.0.0.1:9240/x',
  '/hub/images/0123456789abcdef0123456789abcdef',
  '0123456789abcdef'.repeat(4),
  'hold_0123456789abcdef',
  'E:',
  Array.from({ length: 32 }, () => 'AB').join(':'),
  'cutout:demo',
  '0123456789abcdef'.repeat(2),
  `${'0123456789abcdef'.repeat(2)}01234567`,
  '0123456789abcdef',
  '1:1',
  '1x1',
  'a/b',
  'a:b',
  'llm',
  '#000000',
  'x',
];

/** Values a number leaf is tried with. */
const NUMBERS: readonly number[] = [1, 0, 2, 100, 1024, 4096, 0.5];

/**
 * What a sample is made for: the procedure's name (for its picture paths) and which optional fields of an object are kept: all of
 * them, or the one at that place among the object's optional fields (`-1`: none), for a shape that takes one of two.
 */
interface Mood {
  readonly procedure: string;
  readonly optional: 'all' | number;
}

/** The ways a sample is tried, the fullest first. */
const KEEPS: readonly Mood['optional'][] = ['all', -1, 0, 1, 2];

/** A place on the PC for the field at `trail`: the Windows or the WSL form, and a picture file for a picture's procedure. */
const pathFor = (trail: readonly string[], mood: Mood): string[] => {
  // the pair's two forms name one place: the field's own name (`win`, `wsl`) is not part of it
  const name = (PATH_KEY.test(trail.at(-1) ?? '') ? trail.slice(0, -1) : trail).join('.') || 'here';
  const picture =
    PICTURE_PATHS.has(mood.procedure) ||
    mood.procedure.startsWith('assets.') ||
    ['image', 'current', 'changes', 'frames', 'frame'].some((key) => trail.includes(key));
  const file = picture ? 'pic.png' : name;
  return [`E:\\${POISON}\\${file}`, `/mnt/e/${POISON}/${file}`];
};

/**
 * Fields called a path or a folder that name no place on the PC: a file's place inside a repository, the label of a row's folder.
 * Read by the procedure and the trail of the field.
 */
const notAPlace = (trail: readonly string[], mood: Mood): boolean =>
  trail.join('.').endsWith('origin.path') ||
  (/hub|download/i.test(mood.procedure) &&
    ['path', 'files', 'companions'].includes(trail.at(-1) ?? '')) ||
  (mood.procedure === 'storage.usage' && trail.at(-1) === 'folder');

const stringOf = (schema: z.ZodType, trail: readonly string[], mood: Mood): string => {
  const last = trail.at(-1) ?? '';
  const hinted =
    last === 'author'
      ? ['agent:demo']
      : PATH_KEY.test(last) && !notAPlace(trail, mood)
        ? pathFor(trail, mood)
        : [];
  const ordered = last === 'wsl' ? [...hinted].reverse() : hinted;
  return (
    [...ordered, ...GENERIC_STRINGS].find((candidate) => schema.safeParse(candidate).success) ?? 'x'
  );
};

const numberOf = (schema: z.ZodType): number =>
  NUMBERS.find((candidate) => schema.safeParse(candidate).success) ?? 1;

/** The members of a union a sample is tried against. */
const firstAccepted = (
  options: readonly z.ZodType[],
  make: (one: z.ZodType) => unknown,
): unknown => {
  const tried = options.map((option) => ({ option, value: make(option) }));
  return (tried.find(({ option, value }) => option.safeParse(value).success) ?? tried[0])?.value;
};

/** What a kind of node is sampled from: the node, its parts, the mood, where it stands and the way into a part. */
interface Spot {
  readonly schema: z.ZodType;
  readonly def: Def;
  readonly mood: Mood;
  readonly trail: readonly string[];
  readonly depth: number;
  /** Samples a part of the node, under the key `more` when it is a field. */
  readonly inner: (part: unknown, more?: readonly string[]) => unknown;
}

/** An object's fields: every one, or the required ones and the one optional field `mood.optional` names. */
const objectOf = ({ def, mood, trail, inner }: Spot): unknown => {
  const fields = Object.entries(def.shape as Record<string, z.ZodType>);
  const optionals = fields.filter(([, child]) => defOf(child).type === 'optional');
  return Object.fromEntries(
    fields
      .filter(
        ([key]) =>
          mood.optional === 'all' ||
          optionals[mood.optional]?.[0] === key ||
          !optionals.some(([one]) => one === key),
      )
      .map(([key, child]) => [key, inner(child, [...trail, key])]),
  );
};

/** Nodes that wrap one other: sampled as what they wrap. */
const wrapper = ({ def, inner }: Spot): unknown => inner(def.innerType);

/** How each kind of node is sampled; a kind not here is sampled as `x`. */
const SAMPLERS: Readonly<Record<string, (spot: Spot) => unknown>> = {
  object: objectOf,
  optional: wrapper,
  nullable: wrapper,
  default: wrapper,
  prefault: wrapper,
  nonoptional: wrapper,
  readonly: wrapper,
  catch: wrapper,
  pipe: ({ def, inner }) => inner(def.in),
  lazy: ({ def, depth, inner }) =>
    depth > MAX_DEPTH ? undefined : inner((def.getter as () => unknown)()),
  array: ({ def, depth, inner }) => (depth > MAX_DEPTH ? [] : [inner(def.element)]),
  tuple: ({ def, inner }) => nodes(def.items).map((item) => inner(item)),
  record: ({ def, trail, mood, inner }) => ({
    [stringOf(node(def.keyType), trail, mood)]: inner(def.valueType),
  }),
  union: ({ def, inner }) => firstAccepted(nodes(def.options), (option) => inner(option)),
  intersection: ({ def, inner }) => ({
    ...(inner(def.left) as object),
    ...(inner(def.right) as object),
  }),
  enum: ({ def }) => Object.values(def.entries as Record<string, unknown>)[0],
  literal: ({ def }) => (def.values as unknown[])[0],
  string: ({ schema, trail, mood }) => stringOf(schema, trail, mood),
  template_literal: ({ schema, trail, mood }) => stringOf(schema, trail, mood),
  number: ({ schema }) => numberOf(schema),
  boolean: () => true,
  null: () => null,
  date: () => new Date(0),
  file: () => new File([new Uint8Array([1])], 'a.png', { type: 'image/png' }),
};

/**
 * A value `schema` takes, built from the schema alone: leaves are tried against their own checks, objects keep every field, a
 * union takes its first member that accepts the sample. Any field called a path, a folder or a root holds a marked place on the PC.
 */
function sampleOf(
  schema: z.ZodType,
  mood: Mood,
  trail: readonly string[] = [],
  depth = 0,
): unknown {
  const def = defOf(schema);
  const inner = (part: unknown, more = trail): unknown =>
    sampleOf(node(part), mood, more, depth + 1);
  return (SAMPLERS[def.type] ?? (() => 'x'))({ schema, def, mood, trail, depth, inner });
}

/** A sample of `schema` the schema takes: with every field, else with the required ones only; undefined when neither is taken. */
function takenSample(schema: z.ZodType, procedure: string): unknown {
  for (const optional of KEEPS) {
    const sample = sampleOf(schema, { procedure, optional });
    if (schema.safeParse(sample).success) {
      return sample;
    }
  }
  return undefined;
}

/** The route of a procedure on the studio's HTTP face. */
const routeOf = (name: string): string => `/rpc/${name.replace('.', '/')}`;

/** The procedures with an output the fake answers; the rest answer an empty object. */
const answered = (): readonly ContractProcedure[] => agentProcedures();

/** What a failure of the studio says: a message and a detail that name a folder of the PC, as a refused file would. */
const FAILURE_MESSAGE = `No such file: E:\\${POISON}\\failure.txt (and /mnt/e/${POISON}/failure.txt)`;

/**
 * A fake studio that answers every procedure an agent may call with a sample of its output; `procedures` lists the ones whose
 * output no sample was taken for (they answer a value the schema refuses, which a command reports as a failure).
 */
export async function sampleStudio(): Promise<{ url: string; unsampled: string[] }> {
  const unsampled: string[] = [];
  const given: Record<string, () => unknown> = {};
  for (const procedure of answered()) {
    // an event stream's output is not a schema: the walk's commands never open one
    const output = procedure.output;
    const sample =
      output !== undefined && '_zod' in output ? takenSample(output, procedure.name) : {};
    if (sample === undefined) {
      unsampled.push(procedure.name);
    }
    given[routeOf(procedure.name)] = () => sample ?? {};
  }
  return { url: await fakeStudio(studioRoutes(given)), unsampled };
}

/** The actions an MCP tool takes: the entries of its `action` field, however it is wrapped; none for a tool with no such field. */
export function actionsOf(tool: ToolDefinition): readonly string[] {
  let field: z.ZodType | undefined = tool.input.shape.action as z.ZodType | undefined;
  while (field !== undefined && defOf(field).type !== 'enum') {
    field = defOf(field).innerType as z.ZodType | undefined;
  }
  return field === undefined ? [] : Object.values(defOf(field).entries as Record<string, string>);
}

/** What a tool's handler says of a field its action does not take: the fields it takes follow. */
const TAKES = /does not apply to this action; it takes (.*)$/;

/**
 * One call of `tool` as an agent makes it with its `action`: every field sampled, then only the ones the action takes (a handler
 * names them in its refusal of a stray field). The MCP result, as the client reads it.
 */
export async function callTool(
  tool: ToolDefinition,
  action: string | undefined,
  url: string,
  given?: Record<string, unknown>,
): Promise<CallToolResult> {
  let input = {
    ...(given ?? (takenSample(tool.input, tool.name) as Record<string, unknown>)),
    ...(action === undefined ? {} : { action }),
  };
  for (let round = 0; round < 3; round += 1) {
    const outcome = await tool.run(input, testTool(url).tool);
    const taken =
      'error' in outcome ? TAKES.exec(outcome.error.message)?.[1]?.split(', ') : undefined;
    if (taken === undefined) {
      return toToolResult(outcome, tool.name);
    }
    const keep = new Set(['action', ...taken.filter((name) => name !== 'no fields')]);
    input = Object.fromEntries(Object.entries(input).filter(([key]) => keep.has(key)));
  }
  return toToolResult(await tool.run(input, testTool(url).tool), tool.name);
}

/** A fake studio that refuses every procedure with a message and a detail that name a folder of the PC. */
export async function refusingStudio(): Promise<string> {
  const given: Record<string, () => unknown> = {};
  for (const procedure of answered()) {
    given[routeOf(procedure.name)] = () => ({
      ...appError('NOT_FOUND', 404, FAILURE_MESSAGE),
      json: {
        defined: true,
        code: 'NOT_FOUND',
        status: 404,
        message: FAILURE_MESSAGE,
        data: { reason: 'missing', path: `E:\\${POISON}\\detail` },
      },
    });
  }
  return fakeStudio(studioRoutes(given));
}
