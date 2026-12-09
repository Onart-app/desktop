/**
 * The leak scan of the public tree: reads every file of a folder against the public list (`scan-public.json`), a private word list
 * kept outside the tree, a predicate for paths that may not be there, and the relative imports that lead nowhere. A hit is a file,
 * a line and the id of the rule (or the index of the private entry); the matched text is never kept or printed, so a report can
 * be shared. Built on `node:` only, so a clean checkout runs it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';

/** One rule of the public list, as the JSON holds it. */
export interface ScanRule {
  readonly id: string;
  readonly pattern: string;
  readonly flags: string;
  /** Also read the printable strings of a binary file. */
  readonly binary?: boolean;
  /** A secret-shaped rule: it reads the text as it is, with no noise masked. */
  readonly secret?: boolean;
  /** Matched texts that are fine (tested case-folded). */
  readonly allowMatches?: readonly string[];
  /** Files exempt from this rule (regular expressions over the posix path). */
  readonly allowPaths: readonly string[];
}

/**
 * The folders of this PC that no public file names: every drive crossed with every name. A name is kept in pieces that are joined
 * (written whole, the public list would name the folder itself). This is the one owner of the list: the scan's `pc-path` rule is
 * made from it, and the gate's own path check reads it too.
 */
export interface PcFolders {
  readonly drives: readonly string[];
  readonly names: readonly (readonly string[])[];
}

/** The public list: its rules, the file the scan does not read, and the allow-list handed to the secret scanners. */
export interface PublicList {
  readonly selfPaths: readonly string[];
  readonly pcFolders: PcFolders;
  readonly rules: readonly ScanRule[];
  readonly secrets: {
    readonly allowPaths: readonly string[];
    readonly allowRegexes: readonly string[];
  };
}

/** One entry of the private word list: a plain word (case-folded) or a regular expression. */
export interface PrivateEntry {
  /** The entry's place in the list, counted from 1 over entries only (comments and blank lines do not count). */
  readonly index: number;
  readonly test: (line: string) => boolean;
}

/** A finding: where it is and which rule found it; `line` is 0 for a path, a missing file or a binary file. */
export interface Hit {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
}

/** What a scan reads besides the public list. */
export interface ScanOptions {
  readonly list: PublicList;
  /** The private entries, or none when the list is not at hand. */
  readonly privateEntries?: readonly PrivateEntry[];
  /** Whether a path may not be in the tree at all (the publish's file list). */
  readonly isPrivatePath?: (path: string) => boolean;
}

/** The environment variable that names the private word list's file. */
const PRIVATE_LIST_VARIABLE = 'ONART_SCAN_PRIVATE';

/** The folders a walk of a tree never enters. */
const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['.git', 'node_modules']);

/** How much of a file decides whether it is binary. */
const SNIFF_BYTES = 8000;

/** The shortest printable run of a binary file that is read as a string. */
const MIN_STRING_LENGTH = 8;

/** The shortest base64 run that is masked before words are searched (a thumbnail, a pin). */
const NOISE_LENGTH = 60;

/** Escapes a folder name for a regular expression. */
const escapeName = (name: string): string => name.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&');

/**
 * The folders as paths, `E:/Name`: one for each drive and name. A drive letter alone is no leak and a fixture like `E:\s\a.png`
 * passes, so only these folders are listed.
 */
export const pcFolderList = (folders: PcFolders): string[] =>
  folders.drives.flatMap((drive) => folders.names.map((name) => `${drive}:/${name.join('')}`));

/**
 * The `pc-path` rule made from the list of folders: each folder in each spelling a file may carry (Windows with any separators,
 * Git Bash, WSL), a longer name excepted.
 */
const pcPathRule = (folders: PcFolders): ScanRule => {
  const drive = `[${folders.drives.join('')}]`;
  const names = `(?:${folders.names.map((name) => escapeName(name.join(''))).join('|')})`;
  return {
    id: 'pc-path',
    binary: true,
    flags: 'i',
    pattern: `\\b${drive}:[\\\\/]+${names}\\b|(?<![A-Za-z0-9_.-])/(?:mnt/)?${drive}/${names}\\b`,
    allowPaths: [],
  };
};

/** Reads the public list from `text` (the JSON file's content); the `pc-path` rule comes first, made from `pcFolders`. */
export const parsePublicList = (text: string): PublicList => {
  const list = JSON.parse(text) as PublicList;
  return { ...list, rules: [pcPathRule(list.pcFolders), ...list.rules] };
};

/**
 * The folders the private word list names: its lines that start at a drive (`E:\a`, `E:/a`), as `E:/a`. They are plain entries to
 * the scan; the gate reads them as folders and refuses every spelling.
 */
export const privateFolders = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[A-Za-z]:[\\/]/.test(line))
    .map((line) => line.replaceAll('\\', '/'));

/** Reads the private word list: one entry a line, `#` starts a comment, `/pattern/flags` is a regular expression. */
export const parsePrivateList = (text: string): PrivateEntry[] => {
  const entries: PrivateEntry[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const index = entries.length + 1;
    const regex = /^\/(.+)\/([a-z]*)$/.exec(line);
    if (regex?.[1] !== undefined) {
      const pattern = new RegExp(regex[1], regex[2]);
      entries.push({ index, test: (value) => pattern.test(value) });
    } else {
      const word = line.toLowerCase();
      entries.push({ index, test: (value) => value.toLowerCase().includes(word) });
    }
  }
  return entries;
};

/** Reads the private list the variable names; undefined when it is unset or empty. */
export const readPrivateList = (
  env: Readonly<Record<string, string | undefined>>,
  read: (path: string) => string,
): PrivateEntry[] | undefined => {
  const path = env[PRIVATE_LIST_VARIABLE];
  if (path === undefined || path === '') return undefined;
  return parsePrivateList(read(path));
};

/** Every file under `root`, as posix paths relative to it, sorted. */
export const walkFiles = (root: string): string[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => posix.join(entry.parentPath.replaceAll('\\', '/'), entry.name))
    .map((path) => posix.relative(root.replaceAll('\\', '/'), path))
    .filter((path) => !path.split('/').some((part) => SKIPPED_FOLDERS.has(part)))
    .toSorted();

/** Blanks the long mixed-case base64 runs of a line (thumbnails, pins), keeping the columns. */
const maskNoise = (line: string): string =>
  line.replaceAll(new RegExp(`[A-Za-z0-9+/]{${String(NOISE_LENGTH)},}={0,2}`, 'g'), (run) =>
    /[0-9]/.test(run) && /[A-Z]/.test(run) && /[a-z]/.test(run) ? ' '.repeat(run.length) : run,
  );

interface CompiledRule {
  readonly rule: ScanRule;
  readonly regex: RegExp;
  readonly allowMatches: readonly RegExp[];
  readonly allowPaths: readonly RegExp[];
}

const compileRules = (list: PublicList): CompiledRule[] =>
  list.rules.map((rule) => ({
    rule,
    regex: new RegExp(rule.pattern, `${rule.flags}g`),
    allowMatches: (rule.allowMatches ?? []).map((source) => new RegExp(source, 'i')),
    allowPaths: rule.allowPaths.map((source) => new RegExp(source)),
  }));

/** Whether a rule finds something on `line` that its allow-list does not excuse. */
const finds = (compiled: CompiledRule, line: string): boolean => {
  for (const match of line.matchAll(compiled.regex)) {
    if (!compiled.allowMatches.some((allowed) => allowed.test(match[0]))) return true;
  }
  return false;
};

/** The printable runs of a binary file, one per line. */
const stringsOf = (buffer: Buffer): string[] =>
  buffer
    .toString('latin1')
    .match(new RegExp(`[\\x20-\\x7e]{${String(MIN_STRING_LENGTH)},}`, 'g')) ?? [];

/** The lines of a file as the rules read them: a text file by its lines, a binary one by its printable strings. */
const linesOf = (buffer: Buffer): { binary: boolean; lines: string[] } => {
  const binary = buffer.subarray(0, SNIFF_BYTES).includes(0);
  return { binary, lines: binary ? stringsOf(buffer) : buffer.toString('utf8').split(/\r?\n/) };
};

/** The hits of one file's lines: the public rules, then the private entries. */
const scanLines = (
  target: { file: string; label: string },
  content: { binary: boolean; lines: string[] },
  rules: readonly CompiledRule[],
  options: ScanOptions,
): Hit[] => {
  const { file, label } = target;
  const hits: Hit[] = [];
  const active = rules.filter(
    (compiled) =>
      (!content.binary || compiled.rule.binary === true) &&
      !compiled.allowPaths.some((allowed) => allowed.test(file)),
  );
  content.lines.forEach((line, at) => {
    const place = content.binary ? 0 : at + 1;
    const masked = maskNoise(line);
    for (const compiled of active) {
      if (finds(compiled, compiled.rule.secret === true ? line : masked)) {
        hits.push({ file: label, line: place, rule: compiled.rule.id });
      }
    }
    for (const entry of options.privateEntries ?? []) {
      if (entry.test(masked))
        hits.push({ file: label, line: place, rule: `private#${String(entry.index)}` });
    }
  });
  return hits;
};

/** The private entries and the private-path predicate applied to a file's own path. */
const scanPath = (file: string, options: ScanOptions): Hit[] => {
  const hits: Hit[] = [];
  if (options.isPrivatePath?.(file) === true) hits.push({ file, line: 0, rule: 'private-path' });
  for (const entry of options.privateEntries ?? []) {
    if (entry.test(file)) hits.push({ file, line: 0, rule: `private#${String(entry.index)}` });
  }
  return hits;
};

/**
 * Scans `files` (posix paths relative to `root`) and returns every hit, ordered by file then line. The list's own file is not read.
 * A file whose own path matches a private entry is named `path #<n>` (its place in `files`) in every hit, so a report that names
 * files never spells the word it hides.
 */
export const scanFiles = (root: string, files: readonly string[], options: ScanOptions): Hit[] => {
  const rules = compileRules(options.list);
  const hits: Hit[] = [];
  files.forEach((file, at) => {
    const found = scanPath(file, options);
    const hidden = found.some((hit) => hit.rule.startsWith('private#'));
    const label = hidden ? `path #${String(at + 1)}` : file;
    hits.push(...found.map((hit) => ({ ...hit, file: label })));
    if (options.list.selfPaths.includes(file)) return;
    const content = linesOf(readFileSync(`${root}/${file}`));
    hits.push(...scanLines({ file, label }, content, rules, options));
  });
  return hits;
};

/** The code and style files whose relative imports are followed. */
const SOURCE_FILE = /\.(?:[cm]?[jt]s|vue)$/;

/**
 * A relative import or re-export that starts its line (or the line of its closing brace), a bare `import 'x'`, or a dynamic
 * `import('x')` anywhere: text inside a string or a comment starts with a quote or a marker and is not read as an import.
 */
const IMPORT_SPECIFIER =
  /^\s*(?:(?:import|export)\b[^'"]*\bfrom\s+|\}\s*from\s+|import\s+)['"](\.{1,2}\/[^'"\n]+)['"]|\bimport\(\s*['"](\.{1,2}\/[^'"\n]+)['"]/g;

const EXTENSIONS = ['', '.ts', '.mts', '.js', '.mjs', '.cjs', '.vue', '.json'] as const;

/** Whether the import `specifier` of `file` names a file of the tree (`known`). */
const resolves = (known: ReadonlySet<string>, file: string, specifier: string): boolean => {
  const target = posix.normalize(posix.join(posix.dirname(file), specifier.split(/[?#]/)[0] ?? ''));
  const candidates = EXTENSIONS.flatMap((extension) => [
    `${target}${extension}`,
    `${target}/index${extension === '' ? '.ts' : extension}`,
  ]);
  return candidates.some((candidate) => known.has(candidate));
};

/**
 * The relative imports of the tree that lead to no file of it: a public file that reaches for something the export dropped. One
 * hit per import, on the line that holds it.
 */
export const missingImports = (root: string, files: readonly string[]): Hit[] => {
  const known = new Set(files);
  const hits: Hit[] = [];
  for (const file of files.filter((path) => SOURCE_FILE.test(path))) {
    const lines = readFileSync(`${root}/${file}`, 'utf8').split(/\r?\n/);
    lines.forEach((line, at) => {
      for (const match of line.matchAll(IMPORT_SPECIFIER)) {
        const specifier = match[1] ?? match[2];
        if (specifier !== undefined && !resolves(known, file, specifier)) {
          hits.push({ file, line: at + 1, rule: 'missing-import' });
        }
      }
    });
  }
  return hits;
};

/** `file:line rule` for a hit: a place and a rule, never the text found. */
export const formatHit = (hit: Hit): string =>
  `${hit.file}${hit.line > 0 ? `:${String(hit.line)}` : ''} ${hit.rule}`;

/** The hits counted per rule, in the order the rules first appear. */
export const countByRule = (hits: readonly Hit[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const hit of hits) counts.set(hit.rule, (counts.get(hit.rule) ?? 0) + 1);
  return counts;
};
