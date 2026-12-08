/**
 * The fetch guard of the gate: every file the studio fetches over the network goes through the one download chain (the queue's
 * downloader), so it shows as a row of «Завантаження» with its progress and its stop. An act that needs a file asks the file port
 * of core (`ActFiles`), which the server implements over the chain; nothing else of the product opens a connection to download.
 *
 * The scan covers the product's code: the `src` folder of every app, package and adapter, and `scripts/build-installer` (`.ts`, `.mts`,
 * `.js`, `.mjs`; tests, `testing/` folders, `fake-*` files and snapshots left out). `scripts/engine-install*` is development tooling
 * the product never runs (it records pins and installs from a shell), so it is not scanned and has no class. The SPA's `.vue`
 * files only call their own server and are not read. It refuses, naming the file, the line and the rule:
 *
 * - `fetcher-outside-queue`: an import of `nodeFetch`, `makeNodeFetch`, `makeModelDownloader`, `downloadWheel` or `downloadArchive`
 *   outside the queue's own downloader (`packages/infra/src/models/`) and the chain's builder (`apps/server/src/download-space.ts`);
 *   a barrel's `export … from` only forwards and is not read.
 * - `transport`: `https.get|request`, `http.get|request`, `net.request|fetch`, a named import of `request`, `get` or `fetch` from
 *   `node:http` / `node:https` / `electron`, `downloadURL`, `undici`, or `curl`, `wget`, `bitsadmin`, `Invoke-WebRequest` in a spawn,
 *   outside `packages/infra/src/models/node-fetch.ts`.
 * - `child-download`: a child process that downloads (`uv python install`, `pip compile|sync|install`, `git clone|fetch|pull`),
 *   anywhere. A command that carries `--offline` in its own words (uv reading the files the chain fetched into a folder) fetches
 *   nothing and passes; there is no exception by file.
 * - `fetch-to-disk`: a `fetch(` of a URL that is not loopback, in a function that also writes to disk, unless its file stands in
 *   {@link EXEMPTIONS} with a class of {@link EXEMPT_CLASSES}. A new class is a decision, never an edit of this file alone.
 *
 * Run: `node scripts/checks/fetch-outside-queue.ts`; exit 0 and one line when the tree is clean, 1 with the refusals otherwise.
 */
import '../node-guard.ts';

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

/** The rules the check holds, by the id a refusal names. */
export type FetchRule = 'fetcher-outside-queue' | 'transport' | 'child-download' | 'fetch-to-disk';

/** One refusal: where, and which rule. */
export interface FetchFinding {
  /** The path relative to the repository, with `/`. */
  readonly file: string;
  readonly line: number;
  readonly rule: FetchRule;
  /** What was found, in the code's own words. */
  readonly what: string;
}

/** Where a rule's finding goes. */
type Add = (rule: FetchRule, node: ts.Node, what: string) => void;

/** The classes of a file the check lets fetch without the queue; a new class needs a decision. */
const EXEMPT_CLASSES = ['json', 'image', 'glyph', 'job-output', 'catalog-index'] as const;

/** A class of {@link EXEMPT_CLASSES}. */
export type ExemptClass = (typeof EXEMPT_CLASSES)[number];

/** A product file that fetches outside the queue by class: not a file download the user asks for, so no row. */
export interface Exemption {
  readonly file: string;
  readonly class: ExemptClass;
  /** Why this file needs no row, in a line. */
  readonly why: string;
}

/**
 * The files exempt from `fetcher-outside-queue` and `fetch-to-disk`, each with its class. A transport or a child process that
 * downloads is never exempt. An entry no finding needs is refused as stale, so the table never holds more than the tree uses.
 */
export const EXEMPTIONS: readonly Exemption[] = [
  {
    file: 'packages/infra/src/template-catalog/template-index-source.ts',
    class: 'catalog-index',
    why: 'the templates wheel is read at start-up and on a catalog refresh, no click, so a row would appear unasked',
  },
];

/** The folders and files that are the queue's own downloader and the chain's builder. */
const QUEUE_PLACES: readonly string[] = [
  'packages/infra/src/models/',
  'apps/server/src/download-space.ts',
];

/** The one file that may spawn a transport. */
const TRANSPORT_PLACE = 'packages/infra/src/models/node-fetch.ts';

/** The flag that keeps uv off the network: a command that carries it among its own words downloads nothing. */
const OFFLINE = '--offline';

/** The product's code, by the folder that holds the source: `*` is one folder name. */
const SCAN_ROOTS: readonly string[] = [
  'apps/*/src',
  'packages/*/src',
  'adapters/*/src',
  'scripts/build-installer',
];

const SOURCE_EXTENSIONS = new Set(['.ts', '.mts', '.js', '.mjs']);

const FETCHERS = new Set([
  'nodeFetch',
  'makeNodeFetch',
  'makeModelDownloader',
  'downloadWheel',
  'downloadArchive',
]);

const HTTP_MODULES = new Set(['node:http', 'node:https', 'http', 'https']);
const NET_MODULES = new Set(['node:net', 'net', 'electron']);
const TRANSPORT_CALLS = new Set(['get', 'request', 'fetch']);
const SPAWNERS = new Set(['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync']);
const FETCH_CALLEES = new Set(['fetch', 'fetchImpl', 'nodeFetch']);
const FETCH_HOLDERS = new Set(['globalThis', 'deps', 'options', 'ports']);
const WRITERS = new Set([
  'writeFile',
  'writeFileSync',
  'createWriteStream',
  'appendFile',
  'appendFileSync',
  'pipeline',
]);
const DOWNLOAD_TOOLS =
  /(^|[\s/\\])(curl|wget|bitsadmin)(\.exe)?(\s|$)|Invoke-WebRequest|Start-BitsTransfer/i;
const DOWNLOAD_COMMANDS = [
  /\buv\s+python\s+install\b/,
  /\bpip3?\s+(compile|sync|install)\b/,
  /\bgit\s+(clone|fetch|pull)\b/,
];
const LOOPBACK = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])([:/]|$)/;

const lineOf = (file: ts.SourceFile, node: ts.Node): number =>
  file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;

/** The text of a string-like node, or undefined when it is not one. */
const textOf = (node: ts.Node): string | undefined => {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text;
  return undefined;
};

/** The name a call goes by: `f` of `f(…)`, `f` of `x.f(…)`. */
const calleeName = (call: ts.CallExpression): string | undefined => {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
};

/** `x` of `x.f(…)`, when `x` is a plain name. */
const receiverName = (call: ts.CallExpression): string | undefined => {
  const callee = call.expression;
  return ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
    ? callee.expression.text
    : undefined;
};

/** Every node under `root`, itself included. */
const walk = (root: ts.Node, visit: (node: ts.Node) => void): void => {
  visit(root);
  root.forEachChild((child) => {
    walk(child, visit);
  });
};

const isFunctionLike = (node: ts.Node): boolean =>
  ts.isFunctionDeclaration(node) ||
  ts.isFunctionExpression(node) ||
  ts.isArrowFunction(node) ||
  ts.isMethodDeclaration(node) ||
  ts.isConstructorDeclaration(node) ||
  ts.isGetAccessorDeclaration(node) ||
  ts.isSetAccessorDeclaration(node);

/** The outermost function of a node, or the file itself for module-level code: the unit a fetch and its write belong to. */
const unitOf = (node: ts.Node): ts.Node => {
  if (ts.isSourceFile(node)) return node;
  const above = unitOf(node.parent);
  return ts.isSourceFile(above) && isFunctionLike(node) ? node : above;
};

const isIn = (file: string, places: readonly string[]): boolean =>
  places.some((place) => (place.endsWith('/') ? file.startsWith(place) : file === place));

/** The downloading command an argument list spells, as `pip sync`, or undefined (also for one that runs `--offline`). */
const downloadingWords = (words: readonly string[]): string | undefined => {
  if (words.includes(OFFLINE)) return undefined;
  for (let at = 0; at < words.length; at += 1) {
    const [a, b] = [words[at], words[at + 1]];
    if (a === 'python' && b === 'install') return 'python install';
    if (a === 'pip' && b !== undefined && ['compile', 'sync', 'install'].includes(b)) {
      return `pip ${b}`;
    }
    if (
      a === 'git' &&
      words.slice(at + 1).some((word) => ['clone', 'fetch', 'pull'].includes(word))
    ) {
      return 'git clone|fetch|pull';
    }
  }
  return undefined;
};

/** The words of a spawn's arguments: a download tool named in them (`transport`), or a download command written as one string. */
const readSpawn = (call: ts.CallExpression, add: Add): void => {
  for (const argument of call.arguments) {
    walk(argument, (node) => {
      const text = textOf(node);
      if (text === undefined) return;
      if (DOWNLOAD_TOOLS.test(text)) add('transport', node, text.trim().split(/\s+/)[0] ?? text);
      const offline = text.split(/\s+/).includes(OFFLINE);
      if (!offline && DOWNLOAD_COMMANDS.some((pattern) => pattern.test(text))) {
        add('child-download', node, text.trim().slice(0, 40));
      }
    });
  }
};

/** What the reading of one file works with: where findings go and which names its imports made transports. */
interface Reading {
  readonly add: Add;
  /** The file is the queue's own downloader or the chain's builder: fetchers are its trade. */
  readonly inQueue: boolean;
  /** The names that stand for a module holding connections (`https`, `net` of Electron): `<name>.get(…)` opens one. */
  readonly namespaces: Set<string>;
  /** The names of `get`, `request` or `fetch` imported by themselves from `node:http` or `node:https`. */
  readonly directs: Set<string>;
}

/** One name of an import's `{ … }`: a fetcher outside the queue's places, or a transport made reachable under a name. */
const readSpecifier = (element: ts.ImportSpecifier, module: string, reading: Reading): void => {
  const imported = (element.propertyName ?? element.name).text;
  if (FETCHERS.has(imported) && !reading.inQueue) {
    reading.add('fetcher-outside-queue', element, imported);
  }
  if (HTTP_MODULES.has(module) && TRANSPORT_CALLS.has(imported)) {
    reading.directs.add(element.name.text);
  }
  if (module === 'electron' && imported === 'net') reading.namespaces.add(element.name.text);
};

/** Whether a module is one whose default or namespace import holds connections. */
const connects = (module: string): boolean => HTTP_MODULES.has(module) || NET_MODULES.has(module);

/** One import: `undici` at all, fetchers, and the names a transport can be called by. */
const readImport = (statement: ts.ImportDeclaration, module: string, reading: Reading): void => {
  if (module === 'undici' || module.startsWith('undici/')) {
    reading.add('transport', statement, module);
  }
  const clause = statement.importClause;
  const bindings = clause?.namedBindings;
  if (bindings !== undefined && ts.isNamedImports(bindings)) {
    for (const element of bindings.elements) readSpecifier(element, module, reading);
  } else if (bindings !== undefined && HTTP_MODULES.has(module)) {
    reading.namespaces.add(bindings.name.text);
  }
  if (clause?.name !== undefined && connects(module)) reading.namespaces.add(clause.name.text);
};

/** Reads every import of a file into `reading`. */
const readImports = (source: ts.SourceFile, reading: Reading): void => {
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      readImport(statement, statement.moduleSpecifier.text, reading);
    }
  }
};

/** What a call that opens a connection reads as (`https.get(…)`), or undefined for any other call. */
const transportOf = (call: ts.CallExpression, reading: Reading): string | undefined => {
  const name = calleeName(call);
  const holder = receiverName(call);
  if (ts.isIdentifier(call.expression) && reading.directs.has(call.expression.text)) {
    return `${call.expression.text}(…)`;
  }
  if (name === undefined) return undefined;
  const member =
    TRANSPORT_CALLS.has(name) &&
    holder !== undefined &&
    (reading.namespaces.has(holder) || holder === 'net');
  return member || name === 'downloadURL'
    ? `${holder === undefined ? '' : `${holder}.`}${name}(…)`
    : undefined;
};

/** Whether a call is a `fetch` of an address that is not this PC's: the kind whose body must not be written to disk. */
const isOpenFetch = (call: ts.CallExpression): boolean => {
  const name = calleeName(call);
  const holder = receiverName(call);
  if (name === undefined || !FETCH_CALLEES.has(name)) return false;
  if (holder !== undefined && !FETCH_HOLDERS.has(holder)) return false;
  const first = call.arguments[0];
  const url = first === undefined ? undefined : textOf(first);
  return url === undefined || !LOOPBACK.test(url);
};

/** The calls of a file by unit: where an open fetch is, and where a file is written. */
interface Units {
  readonly fetches: Map<ts.Node, ts.CallExpression>;
  readonly writes: Set<ts.Node>;
}

/** Reads every call of a file: transports and spawns go to `add`, fetches and writes are told by unit. */
const readCalls = (source: ts.SourceFile, reading: Reading, transportOk: boolean): Units => {
  const units: Units = { fetches: new Map(), writes: new Set() };
  walk(source, (node) => {
    if (!ts.isCallExpression(node)) return;
    const transport = transportOk ? undefined : transportOf(node, reading);
    if (transport !== undefined) reading.add('transport', node, transport);
    const name = calleeName(node) ?? '';
    if (SPAWNERS.has(name)) readSpawn(node, reading.add);
    if (isOpenFetch(node)) units.fetches.set(unitOf(node), node);
    if (WRITERS.has(name)) units.writes.add(unitOf(node));
  });
  return units;
};

/** Every array of a file that spells a download command (`['pip', 'sync', …]`). */
const readArrays = (source: ts.SourceFile, add: Add): void => {
  walk(source, (node) => {
    if (!ts.isArrayLiteralExpression(node)) return;
    const command = downloadingWords(node.elements.flatMap((one) => textOf(one) ?? []));
    if (command !== undefined) add('child-download', node, command);
  });
};

/** The import and call rules read from one source file. */
const readSource = (path: string, text: string): FetchFinding[] => {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const found: FetchFinding[] = [];
  const add: Add = (rule, node, what) => {
    found.push({ file: path, line: lineOf(source, node), rule, what });
  };
  const inQueue = isIn(path, QUEUE_PLACES);
  const reading: Reading = {
    add,
    inQueue,
    namespaces: new Set(['https', 'http']),
    directs: new Set(),
  };
  readImports(source, reading);
  const units = readCalls(source, reading, path === TRANSPORT_PLACE);
  readArrays(source, add);
  if (!inQueue) {
    for (const [unit, call] of units.fetches) {
      if (units.writes.has(unit)) {
        add('fetch-to-disk', call, `${calleeName(call) ?? 'fetch'}(…) written to disk`);
      }
    }
  }
  return found;
};

/**
 * The refusals of one source file at `path` (relative to the repository, with `/`), `exemptions` applied: an exempt file's
 * fetcher imports and fetch-to-disk are let through.
 */
export const readFetches = (
  path: string,
  text: string,
  exemptions: readonly Exemption[] = EXEMPTIONS,
): FetchFinding[] => {
  const exempt = exemptions.some((one) => one.file === path);
  return readSource(path, text).filter(
    (one) => !(exempt && (one.rule === 'fetcher-outside-queue' || one.rule === 'fetch-to-disk')),
  );
};

/** Whether a source file is read: not a test, a `testing/` file, a fake or a snapshot. */
const isScanned = (path: string): boolean => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return (
    SOURCE_EXTENSIONS.has(dot < 0 ? '' : name.slice(dot)) &&
    !/\.test\.[cm]?[jt]s$/.test(name) &&
    !name.startsWith('fake-') &&
    !path
      .split('/')
      .some((part) => part === 'testing' || part === '__snapshots__' || part === 'node_modules')
  );
};

/** The folders `pattern` names under `repo`, each `*` standing for one folder name. */
const foldersOf = (repo: string, pattern: string): string[] => {
  let folders = [''];
  for (const part of pattern.split('/')) {
    folders = folders.flatMap((base) => {
      if (part !== '*') return [join(base, part)];
      const dir = join(repo, base);
      return existsSync(dir)
        ? readdirSync(dir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => join(base, entry.name))
        : [];
    });
  }
  return folders.filter((folder) => existsSync(join(repo, folder)));
};

const sourcesIn = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sourcesIn(path) : [path];
  });

/** The product's source files under `repo`, as paths relative to it with `/`. */
export const scannedFiles = (repo: string): string[] =>
  SCAN_ROOTS.flatMap((pattern) => foldersOf(repo, pattern))
    .flatMap((folder) => sourcesIn(join(repo, folder)))
    .map((path) => relative(repo, path).split(sep).join('/'))
    .filter(isScanned)
    .sort();

/** What is wrong with the exemption table itself: a class that is not one, a file that is gone, or an entry no finding needs. */
export const tableProblems = (
  repo: string,
  exemptions: readonly Exemption[],
  used: ReadonlySet<string>,
): string[] =>
  exemptions.flatMap((one) => {
    if (!(EXEMPT_CLASSES as readonly string[]).includes(one.class)) {
      return [
        `${one.file}: the exemption has class "${one.class}", which the table does not hold (${EXEMPT_CLASSES.join(', ')})`,
      ];
    }
    if (!existsSync(join(repo, one.file)))
      return [`${one.file}: the exemption names a file that is gone`];
    return used.has(one.file)
      ? []
      : [`${one.file}: the exemption is stale, no fetch of it needs it`];
  });

/** The way out every refusal names. */
const WAY =
  'fetch it through the file port of core (ActFiles), which the server serves from the download chain, so it shows in «Завантаження»';

/** The refusals of the whole tree at `repo` (each as `file:line rule: what, the way`), and the table's own problems. */
export const fetchRefusals = (
  repo: string,
  exemptions: readonly Exemption[] = EXEMPTIONS,
): string[] => {
  const used = new Set<string>();
  const refusals = scannedFiles(repo).flatMap((file) => {
    const text = readFileSync(join(repo, file), 'utf8');
    const all = readFetches(file, text, []);
    const kept = readFetches(file, text, exemptions);
    if (all.length > kept.length) used.add(file);
    return kept.map((one) => `${one.file}:${String(one.line)} ${one.rule}: ${one.what}; ${WAY}`);
  });
  return [...refusals, ...tableProblems(repo, exemptions, used)];
};

/** Runs the check over the tree this script lies in. */
const main = (): number => {
  const repo = resolve(fileURLToPath(import.meta.url), '..', '..', '..');
  const refusals = fetchRefusals(repo);
  if (refusals.length === 0) {
    process.stdout.write(
      `fetch-outside-queue: ok, ${String(scannedFiles(repo).length)} files read\n`,
    );
    return 0;
  }
  process.stderr.write(`${refusals.join('\n')}\n`);
  return 1;
};

if (import.meta.main) {
  process.exit(main());
}
