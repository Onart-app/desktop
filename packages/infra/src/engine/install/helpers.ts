/**
 * Pure helpers of the engine installer: path rules,
 * environment building, the uv cache choice, requirement names, tool versions and the
 * model-paths template. No I/O here, so every rule is unit-tested in `helpers.test.ts`.
 */
import { win32 } from 'node:path';

import { isRecord } from '@onart/contracts';

/** Drive of an absolute Windows path ("E:"), or undefined for UNC and relative paths. */
export function driveOf(path: string): string | undefined {
  const letter = /^([a-z]):[\\/]/i.exec(path)?.[1];
  return letter === undefined ? undefined : `${letter.toUpperCase()}:`;
}

/** True when path is root itself or below it; Windows paths compare without case. */
export function isInside(path: string, root: string): boolean {
  const child = win32.resolve(path).toLowerCase();
  const parent = win32.resolve(root).toLowerCase().replace(/\\+$/, '');
  return child === parent || child.startsWith(`${parent}\\`);
}

/** Inputs of {@link locationProblem}: the folders we only read and the system drive. */
export type LocationRules = Readonly<{
  /** Read-only roots (Comfy Desktop and the model folders) and their link targets. */
  roots: readonly string[];
  /** The system drive, e.g. "C:", where nothing of ours goes; undefined when the install keeps no such guard. */
  systemDrive: string | undefined;
}>;

/**
 * Why an install location is refused, or undefined when it is fine. `real` is the target
 * of path when path is a link or junction, so a link into a protected root is caught too.
 */
export function locationProblem(
  label: string,
  path: string,
  rules: LocationRules,
  real: string = path,
): string | undefined {
  const drive = driveOf(path);
  if (drive === undefined) return `${label} ${path}: use a local drive path such as F:\\engine`;
  const system = rules.systemDrive?.toUpperCase();
  if (system !== undefined && (drive === system || driveOf(real) === system)) {
    return `${label} ${path} is on ${system}; nothing of ours goes there`;
  }
  const root = rules.roots.find(
    (candidate) => isInside(path, candidate) || isInside(real, candidate),
  );
  return root === undefined ? undefined : `${label} ${path} is inside ${root}, read-only for us`;
}

/** The folder inside an engine home that holds uv's cache when the studio makes its own. */
export const HOME_UV_CACHE = '.uv-cache';

/**
 * The uv cache: the environment's UV_CACHE_DIR when it is set and off the system drive (the
 * a cache the user already keeps on another drive is reused; with no system drive to keep off, any drive),
 * else `<home>\.uv-cache`.
 */
export function chooseUvCache(
  envValue: string | undefined,
  home: string,
  systemDrive: string | undefined,
): { dir: string; source: 'UV_CACHE_DIR' | 'home' } {
  const value = envValue?.trim() ?? '';
  const drive = driveOf(value);
  if (drive !== undefined && drive !== systemDrive?.toUpperCase()) {
    return { dir: win32.resolve(value), source: 'UV_CACHE_DIR' };
  }
  return { dir: win32.join(home, HOME_UV_CACHE), source: 'home' };
}

/** Copy of base with overrides; Windows env names ignore case, undefined removes a name. */
export function withEnv(
  base: Readonly<Record<string, string | undefined>>,
  overrides: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const replaced = new Set(Object.keys(overrides).map((name) => name.toUpperCase()));
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) {
    if (value !== undefined && !replaced.has(name.toUpperCase())) env[name] = value;
  }
  for (const [name, value] of Object.entries(overrides)) {
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/** Normalized names (PEP 503) of the requirements in a requirements file. */
export function requirementNames(text: string): Set<string> {
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const name = /^\s*([a-z0-9][a-z0-9._-]*)/i.exec(line.replace(/#.*/, ''))?.[1];
    if (name !== undefined) names.add(name.toLowerCase().replace(/[-_.]+/g, '-'));
  }
  return names;
}

/** Fills {{NAME}} placeholders; values sit in single-quoted YAML, so quotes are doubled. */
export function renderTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (_placeholder, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`model-paths template: no value for {{${name}}}`);
    return value.replaceAll("'", "''");
  });
}

/** The JSON object in text, or undefined when text is not one. */
export function parseRecord(text: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** A dotted version as numbers: major, minor, patch. */
export type Version = readonly [number, number, number];

/**
 * The first `x.y.z` in a tool's `--version` output (`git version 2.52.0.windows.1`,
 * `uv 0.11.23 (3cdf50e09 …)`), or undefined when there is none.
 */
export function parseVersion(text: string): Version | undefined {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  if (match === null) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** True when `found` is the same as or newer than `minimum` (a "x.y.z" text). */
export function atLeast(found: Version, minimum: string): boolean {
  const wanted = parseVersion(minimum);
  if (wanted === undefined) throw new Error(`not a version: ${minimum}`);
  for (const [index, part] of wanted.entries()) {
    const have = found[index] ?? 0;
    if (have !== part) return have > part;
  }
  return true;
}

/** A command as one printable line; arguments with spaces or quotes are quoted. */
export function shown(command: string, args: readonly string[]): string {
  return [command, ...args].map((arg) => (/[\s"]/.test(arg) ? `"${arg}"` : arg)).join(' ');
}
