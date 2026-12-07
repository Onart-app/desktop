import { readFile } from 'node:fs/promises';

import { resolvePathArg } from '@onart/contracts';

import { CliAbort, invalidInput } from './failure.ts';
import { isAbsolutePath } from './path-input.ts';
import { readText } from './text-input.ts';

import type { PathContext } from '@onart/contracts';

/** How typed paths are read: the working directory and distro of the caller, and whether a relative path is refused (MCP has no cwd to mean). */
export interface ApiPaths extends PathContext {
  readonly absoluteOnly: boolean;
}

type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The branch lists of a JSON Schema node. */
const BRANCHES = ['allOf', 'anyOf', 'oneOf'] as const;

/** A schema node with its `$ref` followed (`#/$defs/<name>`, or `#` for the root). */
const followed = (node: Node, root: Node): Node => {
  const ref = node.$ref;
  if (typeof ref !== 'string') {
    return node;
  }
  const defs = isNode(root.$defs) ? root.$defs : {};
  const target = ref === '#' ? root : defs[ref.replace(/^#\/\$defs\//, '')];
  return isNode(target) ? target : node;
};

/** `typed` as the Windows path the studio takes; a refusal names the field `at`. */
function windowsPath(typed: string, at: string, paths: ApiPaths): string {
  if (paths.absoluteOnly && !isAbsolutePath(typed)) {
    throw new CliAbort(
      invalidInput(
        `${at}: "${typed}" is not an absolute path: give a full path (E:\\… or /mnt/e/…)`,
        {
          field: at,
        },
      ),
    );
  }
  try {
    return resolvePathArg(typed, paths).win;
  } catch (error) {
    if (error instanceof RangeError) {
      throw new CliAbort(invalidInput(`${at}: ${error.message}`, { field: at }));
    }
    throw error;
  }
}

/** The file a `@<path>` string at a file field names, read into a `File` (multipart on the wire). */
async function uploadAt(typed: string, at: string, paths: ApiPaths): Promise<File> {
  if (!typed.startsWith('@')) {
    throw new CliAbort(
      invalidInput(`${at} is a file: write @<path> (any path form)`, { field: at }),
    );
  }
  const win = windowsPath(typed.slice(1), at, paths);
  try {
    return new File([await readFile(win)], win.split('\\').at(-1) ?? 'file');
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    throw new CliAbort(
      invalidInput(
        `${at}: cannot read ${win}: ${typeof code === 'string' ? code : String(error)}`,
        {
          field: at,
        },
      ),
    );
  }
}

/** The most levels of a schema followed through branches without consuming the value (a guard against a cyclic schema). */
const MAX_DEPTH = 64;

/** Where the walk is: the whole schema (for `$ref`), how paths are read and how deep it has gone. */
interface Walk {
  readonly root: Node;
  readonly paths: ApiPaths;
  readonly depth: number;
}

/** The value of a leaf position (a path or a file) with its string turned into what the studio takes; others are left as they are. */
function leaf(schema: Node, value: unknown, at: string, walk: Walk): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  if (schema.format === 'path') {
    return windowsPath(value, at, walk.paths);
  }
  return schema.format === 'binary' ? uploadAt(value, at, walk.paths) : value;
}

/** True for a node that is a path or a file position itself (a leaf of the walk). */
const isLeafNode = (node: Node): boolean => node.format === 'path' || node.format === 'binary';

/** A leaf branch takes a string that says something: `''` is not a path (the reset value of a path setting stays as it is). */
const leafAccepts = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';

/**
 * `value` passed through the branches of `schema`. `allOf` branches all apply, in turn. Of `anyOf` / `oneOf` the branches that are
 * not themselves a path or a file position (an object holding some) are passed in turn too; a path or file branch rewrites the
 * value only when it is the one such branch that accepts it, so a union of `''` and a folder leaves `''` alone.
 */
async function throughBranches(
  schema: Node,
  value: unknown,
  at: string,
  walk: Walk,
): Promise<unknown> {
  let out = value;
  for (const key of BRANCHES) {
    const branches = (Array.isArray(schema[key]) ? schema[key] : [])
      .filter(isNode)
      .map((branch) => followed(branch, walk.root));
    const leaves = key === 'allOf' ? [] : branches.filter(isLeafNode);
    const leaf = leaves.length === 1 && leafAccepts(value) ? leaves[0] : undefined;
    for (const branch of branches) {
      if (!leaves.includes(branch) || branch === leaf) {
        out = await visit(branch, out, at, walk);
      }
    }
  }
  return out;
}

/** The items of an array and the members of an object, each through the schema of its position. */
async function throughChildren(
  schema: Node,
  value: unknown,
  at: string,
  walk: Walk,
): Promise<unknown> {
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const [index, item] of value.entries()) {
      items.push(
        isNode(schema.items)
          ? await visit(schema.items, item, `${at}[${String(index)}]`, walk)
          : item,
      );
    }
    return items;
  }
  if (!isNode(value)) {
    return value;
  }
  const properties = isNode(schema.properties) ? schema.properties : {};
  const copy: Node = { ...value };
  for (const [key, item] of Object.entries(value)) {
    const child = properties[key] ?? schema.additionalProperties;
    if (isNode(child)) {
      copy[key] = await visit(child, item, at === '' ? key : `${at}.${key}`, walk);
    }
  }
  return copy;
}

/** `value` with the strings at path positions translated and the `@<path>` strings at file positions read. */
async function visit(node: Node, value: unknown, at: string, walk: Walk): Promise<unknown> {
  if (walk.depth > MAX_DEPTH) {
    return value;
  }
  const schema = followed(node, walk.root);
  if (schema.format === 'path' || schema.format === 'binary') {
    return leaf(schema, value, at, walk);
  }
  const deeper = { ...walk, depth: walk.depth + 1 };
  return throughChildren(schema, await throughBranches(schema, value, at, deeper), at, deeper);
}

/**
 * The input of a procedure as it goes on the wire: the strings at path positions of `jsonSchema` (the procedure's input as JSON
 * Schema, a path is `format: "path"`) translated from any path form to the Windows one, and the strings at file positions
 * (`format: "binary"`) read as files — they must be written `@<path>`. The value is otherwise sent as it was typed.
 * @throws {CliAbort} `INVALID_INPUT` naming the field, for a path that cannot be read as one or a file that cannot be read.
 */
export const prepareInput = (jsonSchema: Node, input: unknown, paths: ApiPaths): Promise<unknown> =>
  visit(jsonSchema, input, '', { root: jsonSchema, paths, depth: 0 });

/**
 * `--input`: JSON text, or `@<file>` holding it (a path in any form; read like `--prompt-file`, byte-order mark and ends trimmed).
 * @throws {CliAbort} `INVALID_INPUT` when the file cannot be read or the text is not JSON.
 */
export async function readInputText(text: string, paths: PathContext): Promise<unknown> {
  const fromFile = text.startsWith('@');
  let source: string | undefined;
  try {
    source = await readText(
      {
        name: 'input',
        inline: fromFile ? undefined : text,
        file: fromFile ? text.slice(1) : undefined,
      },
      { ...paths, readStdin: undefined },
    );
  } catch (error) {
    throw new CliAbort(
      invalidInput(error instanceof Error ? error.message : String(error), { field: '--input' }),
    );
  }
  try {
    return JSON.parse(source ?? '');
  } catch (error) {
    throw new CliAbort(
      invalidInput(
        `--input is not JSON: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }
}
