import type { z } from 'zod';

/** What `parseStored` adds to zod's own result: the dotted path of each key it dropped (empty when it dropped none or failed). */
interface IgnoredKeys {
  readonly ignored: readonly string[];
}

/** zod's `safeParse` result with the keys `parseStored` dropped. */
export type StoredParse<T> = (z.ZodSafeParseSuccess<T> | z.ZodSafeParseError<T>) & IgnoredKeys;

/** Unknown keys of one object: the path to it and the names. */
interface Unknown {
  readonly path: readonly PropertyKey[];
  readonly keys: readonly string[];
}

/** The most rounds of parse-drop-parse: a drop can uncover another unknown key only behind a union's branch. */
const ROUNDS = 6;

/** `issues` read as unknown keys alone, or `undefined` when any issue is another kind. */
function unknownKeysOf(
  issues: readonly z.core.$ZodIssue[],
  prefix: readonly PropertyKey[],
): Unknown[] | undefined {
  const found: Unknown[] = [];
  for (const issue of issues) {
    const path = [...prefix, ...issue.path];
    if (issue.code === 'unrecognized_keys') {
      found.push({ path, keys: issue.keys });
    } else if (issue.code === 'invalid_union') {
      const branch = cheapestBranch(issue.errors, path);
      if (branch === undefined) {
        return undefined;
      }
      found.push(...branch);
    } else {
      return undefined;
    }
  }
  return found.length === 0 ? undefined : found;
}

/** Of a union's branches, the one that fails on unknown keys alone with the fewest of them (a branch's errors have paths relative to the union). */
function cheapestBranch(
  branches: readonly (readonly z.core.$ZodIssue[])[],
  prefix: readonly PropertyKey[],
): Unknown[] | undefined {
  let best: Unknown[] | undefined;
  let bestCount = Infinity;
  for (const errors of branches) {
    const found = unknownKeysOf(errors, prefix);
    const count = found?.reduce((sum, one) => sum + one.keys.length, 0) ?? Infinity;
    if (found !== undefined && count < bestCount) {
      best = found;
      bestCount = count;
    }
  }
  return best;
}

/** `value` without `keys` at `path`: a copy along that path only, `value` itself is never touched. */
function without(value: unknown, path: readonly PropertyKey[], keys: readonly string[]): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const [head, ...rest] = path;
  if (head === undefined) {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
  }
  if (Array.isArray(value)) {
    const index = Number(head);
    return value.map((item: unknown, at) => (at === index ? without(item, rest, keys) : item));
  }
  const record = value as Record<PropertyKey, unknown>;
  return { ...record, [head]: without(record[head], rest, keys) };
}

const dotted = (path: readonly PropertyKey[], key: string): string =>
  [...path, key].map(String).join('.');

/**
 * Parses a record the studio stored earlier. A key this build does not know (a newer build wrote it) is dropped, never fatal: when
 * every issue of the parse is an unknown key (at any depth, inside a union's branch or a record's value too), the keys are dropped
 * from a copy of `input` and it parses again; each key's dotted path is in `ignored`. Any other issue fails as the plain parse does,
 * so a wrong value of a known key is still refused. `input` is never changed. Authored input (a request, a manifest, a procedure's
 * input) never goes through here: it stays strict.
 */
export function parseStored<S extends z.ZodType>(
  schema: S,
  input: unknown,
): StoredParse<z.output<S>> {
  const plain = schema.safeParse(input);
  if (plain.success) {
    return { ...plain, ignored: [] };
  }
  let current = input;
  const ignored: string[] = [];
  let result: z.ZodSafeParseResult<z.output<S>> = plain;
  for (let round = 0; round < ROUNDS && !result.success; round += 1) {
    const unknown = unknownKeysOf(result.error.issues, []);
    if (unknown === undefined) {
      return { ...plain, ignored: [] };
    }
    for (const { path, keys } of unknown) {
      current = without(current, path, keys);
      ignored.push(...keys.map((key) => dotted(path, key)));
    }
    result = schema.safeParse(current);
  }
  return result.success ? { ...result, ignored } : { ...plain, ignored: [] };
}

/** {@link parseStored} that throws the `ZodError` where the plain `parse` would: for a read that has no way to go on with a bad record. */
export function readStored<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = parseStored(schema, input);
  if (!parsed.success) {
    throw parsed.error;
  }
  return parsed.data;
}
