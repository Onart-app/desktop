/**
 * The core-literals guard (`core-literals.test.ts`): core stays model- and engine-agnostic, so no string literal in
 * `packages/core/src` (tests aside) names an adapter id, an adapter package or an engine kind. The forbidden names come from
 * every `adapters/<name>/manifest.json` (and every template entry's manifest), so a new adapter is covered without touching
 * this file. Comments may mention them (they are not nodes).
 */
import '../node-guard.ts';

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import ts from 'typescript';

/** The names core must not spell. */
export interface Names {
  /** Matched as a whole word inside a literal: adapter ids and their package names. */
  readonly contained: readonly string[];
  /** Matched as the whole literal: engine kinds (`stub` is too common a word to search for). */
  readonly exact: readonly string[];
}

interface AdapterManifest {
  readonly id: string;
  readonly engine: string;
}

/** The manifests an adapter package holds: its `manifest.json`, or (the template adapter) one per entry of its `seed/catalog.json`. */
const manifestsOf = (repo: string, folder: string): AdapterManifest[] => {
  const dir = join(repo, 'adapters', folder);
  if (existsSync(join(dir, 'manifest.json'))) {
    return [JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as AdapterManifest];
  }
  const seed = join(dir, 'seed', 'catalog.json');
  return existsSync(seed)
    ? (
        JSON.parse(readFileSync(seed, 'utf8')) as {
          entries: { entry: { manifest: AdapterManifest } }[];
        }
      ).entries.map((one) => one.entry.manifest)
    : [];
};

/** The adapter ids, adapter package names and engine kinds of the adapters under `<repo>/adapters`. */
export const forbiddenNames = (repo: string): Names => {
  const folders = readdirSync(join(repo, 'adapters'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const manifests = folders.flatMap((folder) => manifestsOf(repo, folder));
  return {
    contained: [
      ...manifests.map((manifest) => manifest.id),
      ...folders.map((folder) => `@onart/${folder}`),
    ],
    exact: [...new Set(manifests.map((manifest) => manifest.engine))],
  };
};

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });

/** Every string and template literal text of a TypeScript source (comments are not nodes). */
const literals = (file: string, text: string): string[] => {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      found.push(node.text);
    }
    node.forEachChild(visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return found;
};

/** `name` inside `literal`, not as part of a longer id (`stub` is not in `stubborn`). */
const holds = (literal: string, name: string): boolean => {
  const escaped = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9._@/-])${escaped}($|[^a-z0-9._/-])`, 'i').test(literal);
};

/** The literals of source `text` that spell one of `names`, as `file: "literal"`. */
export const offences = (file: string, text: string, names: Names): string[] =>
  literals(file, text)
    .filter(
      (literal) =>
        names.exact.includes(literal) || names.contained.some((name) => holds(literal, name)),
    )
    .map((literal) => `${file}: "${literal}"`);

/** The offences of every source of `<repo>/packages/core/src` against the adapters of `repo`, with paths relative to it. */
export const coreOffences = (repo: string): string[] => {
  const names = forbiddenNames(repo);
  return sourceFiles(join(repo, 'packages', 'core', 'src')).flatMap((path) =>
    offences(relative(repo, path), readFileSync(path, 'utf8'), names),
  );
};
