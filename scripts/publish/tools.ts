/**
 * The two secret scanners, run as pinned command-line binaries: gitleaks and trufflehog (verified results only). Each pin names the
 * release archive, its sha256 as the project's release page lists it, and the program inside; a download that does not match is
 * deleted and refused. The binaries live in a cache folder of the caller's choosing, never in the tree.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

import type { Hit, PublicList } from './scan.ts';

/** A scanner release: where it is fetched from and what the archive must hash to. */
export interface ToolPin {
  readonly name: string;
  readonly version: string;
  /** The release archive's file name. */
  readonly archive: string;
  readonly url: string;
  readonly sha256: string;
  /** The program's file name inside the archive. */
  readonly program: string;
}

/** gitleaks, Windows x64, from its release page's checksum list. */
export const GITLEAKS: ToolPin = {
  name: 'gitleaks',
  version: '8.30.1',
  archive: 'gitleaks_8.30.1_windows_x64.zip',
  url: 'https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_windows_x64.zip',
  sha256: 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e',
  program: 'gitleaks.exe',
};

/** trufflehog, Windows x64, from its release page's checksum list. */
export const TRUFFLEHOG: ToolPin = {
  name: 'trufflehog',
  version: '3.100.1',
  archive: 'trufflehog_3.100.1_windows_amd64.tar.gz',
  url: 'https://github.com/trufflesecurity/trufflehog/releases/download/v3.100.1/trufflehog_3.100.1_windows_amd64.tar.gz',
  sha256: 'c09bf4660d3d38adb270932bb5cd58ee572867b315cf70dccfe3d217654016ea',
  program: 'trufflehog.exe',
};

/** The sha256 of a file, as lower-case hex. */
const sha256OfFile = async (file: string): Promise<string> => {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
};

/** Why the archive at `file` is not the pinned release, or undefined when it is. */
const pinProblem = async (pin: ToolPin, file: string): Promise<string | undefined> => {
  const actual = await sha256OfFile(file);
  return actual === pin.sha256
    ? undefined
    : `${pin.archive} does not match its pinned sha256 (pinned ${pin.sha256}, got ${actual})`;
};

/** What `ensureTool` needs from the machine, replaceable in a test. */
export interface ToolPorts {
  readonly download: (url: string, file: string) => Promise<void>;
  readonly extract: (archive: string, folder: string) => void;
}

/** Fetches `url` to `file` with the platform's `fetch`. */
const fetchTo = async (url: string, file: string): Promise<void> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${String(response.status)}`);
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
};

/** The system's `tar` (bsdtar reads zip and tar alike; on Windows the one Windows carries, not a Unix port that reads `E:` as a host). */
const tarProgram = (): string =>
  process.platform === 'win32'
    ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';

/** Unpacks a zip or tar archive with the system's `tar`. */
export const extractWithTar = (archive: string, folder: string): void => {
  mkdirSync(folder, { recursive: true });
  const done = spawnSync(tarProgram(), ['-xf', archive, '-C', folder], { encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`tar could not unpack ${archive}: ${done.stderr}`);
};

const REAL_PORTS: ToolPorts = { download: fetchTo, extract: extractWithTar };

/**
 * The path of a pinned scanner's program under `cacheDir`, fetched, checked against its sha256 and unpacked when it is not there
 * yet. A mismatching archive is removed and refused.
 */
export const ensureTool = async (
  pin: ToolPin,
  cacheDir: string,
  ports: ToolPorts = REAL_PORTS,
): Promise<string> => {
  const folder = join(cacheDir, `${pin.name}-${pin.version}`);
  const program = join(folder, pin.program);
  if (existsSync(program)) return program;
  mkdirSync(cacheDir, { recursive: true });
  const archive = join(cacheDir, pin.archive);
  if (!existsSync(archive) || (await pinProblem(pin, archive)) !== undefined) {
    const part = `${archive}.part`;
    await ports.download(pin.url, part);
    const problem = await pinProblem(pin, part);
    if (problem !== undefined) {
      rmSync(part, { force: true });
      throw new Error(problem);
    }
    renameSync(part, archive);
  }
  ports.extract(archive, folder);
  if (!existsSync(program)) throw new Error(`${pin.archive} holds no ${pin.program}`);
  return program;
};

/** The folders of a checkout that are no part of the tree: installed packages, git's own, caches. */
const NOT_THE_TREE: readonly string[] = [
  '(?:^|[\\\\/])node_modules[\\\\/]',
  '(?:^|[\\\\/])\\.git[\\\\/]',
  '(?:^|[\\\\/])\\.cache[\\\\/]',
];

/** The gitleaks configuration: its default rules and the list's allow-list of paths and values. */
const gitleaksConfig = (list: PublicList): string => {
  const quote = (source: string): string => `'''${source}'''`;
  return [
    '[extend]',
    'useDefault = true',
    '',
    '[allowlist]',
    'description = "test values, hash pins, inline thumbnails and what is no part of the tree"',
    `paths = [${[...NOT_THE_TREE, ...list.secrets.allowPaths].map(quote).join(', ')}]`,
    `regexes = [${list.secrets.allowRegexes.map(quote).join(', ')}]`,
    '',
  ].join('\n');
};

/** `path` as a posix path relative to `root`. */
const relativePosix = (root: string, path: string): string =>
  relative(resolve(root), resolve(root, path)).replaceAll('\\', '/');

/** The hits of a gitleaks JSON report (its secret values are never read). */
export const parseGitleaksReport = (json: string, root: string): Hit[] => {
  const findings = JSON.parse(json === '' ? '[]' : json) as {
    File?: string;
    StartLine?: number;
    RuleID?: string;
  }[];
  return findings.map((found) => ({
    file: relativePosix(root, found.File ?? ''),
    line: found.StartLine ?? 0,
    rule: `gitleaks:${found.RuleID ?? 'unknown'}`,
  }));
};

interface TrufflehogFinding {
  readonly DetectorName?: string;
  readonly SourceMetadata?: {
    readonly Data?: { readonly Filesystem?: { readonly file?: string; readonly line?: number } };
  };
}

/** The hits of trufflehog's JSON lines, minus the files the list allows (its raw secret values are never read). */
export const parseTrufflehogLines = (text: string, root: string, list: PublicList): Hit[] => {
  const allowed = list.secrets.allowPaths.map((source) => new RegExp(source));
  const hits: Hit[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    const found = JSON.parse(line) as TrufflehogFinding;
    const where = found.SourceMetadata?.Data?.Filesystem;
    if (where?.file === undefined) continue;
    const file = relativePosix(root, where.file);
    if (allowed.some((path) => path.test(file))) continue;
    hits.push({
      file,
      line: where.line ?? 0,
      rule: `trufflehog:${found.DetectorName ?? 'unknown'}`,
    });
  }
  return hits;
};

/** Runs gitleaks over `root`, its report and configuration written in `scratch`; returns its hits. */
export const runGitleaks = (
  program: string,
  root: string,
  list: PublicList,
  scratch: string,
): Hit[] => {
  mkdirSync(scratch, { recursive: true });
  const config = join(scratch, 'gitleaks.toml');
  const report = join(scratch, 'gitleaks-report.json');
  writeFileSync(config, gitleaksConfig(list));
  const done = spawnSync(
    program,
    [
      'dir',
      root,
      '--config',
      config,
      '--report-format',
      'json',
      '--report-path',
      report,
      '--redact=100',
      '--no-banner',
      '--exit-code',
      '0',
    ],
    { encoding: 'utf8' },
  );
  if (done.status !== 0)
    throw new Error(`gitleaks failed (exit ${String(done.status)}): ${done.stderr.slice(-400)}`);
  return parseGitleaksReport(existsSync(report) ? readFileSync(report, 'utf8') : '', root);
};

/** Runs trufflehog over `root`, verified results only; returns its hits. */
export const runTrufflehog = (
  program: string,
  root: string,
  list: PublicList,
  scratch: string,
): Hit[] => {
  mkdirSync(scratch, { recursive: true });
  const excluded = join(scratch, 'trufflehog-exclude.txt');
  writeFileSync(excluded, `${NOT_THE_TREE.join('\n')}\n`);
  const done = spawnSync(
    program,
    [
      'filesystem',
      root,
      '--results=verified',
      '--json',
      '--no-update',
      '--no-color',
      '--exclude-paths',
      excluded,
    ],
    { encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  if (done.status !== 0)
    throw new Error(`trufflehog failed (exit ${String(done.status)}): ${done.stderr.slice(-400)}`);
  return parseTrufflehogLines(done.stdout, root, list);
};
