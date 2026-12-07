import { isRecord } from '@onart/contracts';

/** A JSON object as a shaper reads it. */
export type Json = Record<string, unknown>;

/** What a shaper knows of the command that ran. */
export interface AnswerRun {
  /** The command's path, dotted: `run`, `project.list`. */
  readonly path: string;
  /** Its operands (`models flux1-dev`: `['flux1-dev']`). */
  readonly args: readonly string[];
  /** Its options, as commander parsed them. */
  readonly opts: Readonly<Record<string, unknown>>;
  /** Whether paths read in the WSL form. */
  readonly wsl: boolean;
}

/** Turns the result of one command into its default answer. */
export type Shaper = (result: Json, run: AnswerRun) => unknown;

/** The objects of a list, or none when `value` is no list. */
export const rows = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

/** `value` when it is an object, else an empty one. */
export const record = (value: unknown): Json => (isRecord(value) ? value : {});

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (isRecord(value) && Object.keys(value).length === 0);

/** `value` without its null, undefined, empty text, empty list and empty object fields, at every depth; the top-level fields named in `lists` stay when they are empty lists. */
export function compact<T>(value: T, lists: readonly string[] = []): T {
  if (Array.isArray(value)) {
    return (value as unknown[]).map((one) => compact(one)) as T;
  }
  if (!isRecord(value)) {
    return value;
  }
  const kept = Object.entries(value)
    .map(([key, field]) => [key, compact(field)] as const)
    .filter(([key, field]) => !isEmpty(field) || (lists.includes(key) && Array.isArray(field)));
  return Object.fromEntries(kept) as T;
}

/** The one path form an answer gives: the WSL form in WSL, else the Windows form. */
export function fileOf(pair: unknown, wsl: boolean): string | undefined {
  const paths = record(pair);
  const path = wsl ? paths.wsl : paths.win;
  return typeof path === 'string' ? path : undefined;
}

/** A line of at most `max` characters. */
export const clip = (text: unknown, max: number): string | undefined =>
  typeof text !== 'string' ? undefined : text.length <= max ? text : `${text.slice(0, max - 1)}…`;

/** The frame as an agent acts on it: where its file is, its seed and its size. */
export const frameRow = (frame: Json, wsl: boolean): Json =>
  compact({
    id: frame.id,
    file: fileOf(record(frame.files).image, wsl),
    seed: frame.seed,
    width: frame.width,
    height: frame.height,
  });

/** The names of the objects of a list: a model's modes and knobs. */
export const namesOf = (list: unknown): unknown[] => rows(list).map((one) => one.name);

/** Megabytes of a byte count, whole. */
export const megabytes = (bytes: unknown): number | undefined =>
  typeof bytes === 'number' ? Math.round(bytes / 1_048_576) : undefined;

/** Gigabytes of a byte count, one decimal. */
export const gigabytes = (bytes: unknown): number | undefined =>
  typeof bytes === 'number' ? Math.round(bytes / 1e8) / 10 : undefined;

/** ` --name value` for the options a `next` command repeats; text is quoted when it needs it. */
export function repeatFlag(name: string, value: unknown): string {
  if (value === true) {
    return ` --${name}`;
  }
  if (typeof value !== 'string' && typeof value !== 'number') {
    return '';
  }
  const text = String(value);
  return ` --${name} ${/^[\w.:-]+$/.test(text) ? text : JSON.stringify(text)}`;
}

/** `value` without the fields named in `keys`. */
export const without = (value: unknown, keys: readonly string[]): Json =>
  Object.fromEntries(Object.entries(record(value)).filter(([key]) => !keys.includes(key)));

/** `value` with the fields named in `keys` left out at every depth. */
export const withoutDeep = <T>(value: T, keys: readonly string[]): T => {
  if (Array.isArray(value)) {
    return (value as unknown[]).map((one) => withoutDeep(one, keys)) as T;
  }
  return isRecord(value)
    ? (Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => !keys.includes(key))
          .map(([key, one]) => [key, withoutDeep(one, keys)]),
      ) as T)
    : value;
};

/** Whether a path is a picture's file: the one place an answer may name. */
const isPicture = (path: string): boolean => /\.(?:png|jpe?g|webp)$/i.test(path);

/** `text` without the folders of this PC: a Windows or WSL path reads `<path>`, a picture's file stays. */
export const withoutPaths = (text: unknown): string | undefined =>
  typeof text === 'string'
    ? text.replaceAll(
        /(?<![A-Za-z])[A-Za-z]:[\\/][^\s"'),;]*|\/mnt\/[a-z]\/[^\s"'),;]*|\\\\[^\\\s"']+\\[^\s"'),;]*/g,
        (path) => (isPicture(path) ? path : '<path>'),
      )
    : undefined;

/** Whether `value` is a `{ win, wsl }` pair that is not a picture's. */
const isFolderPair = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.win === 'string' &&
  typeof value.wsl === 'string' &&
  !isPicture(value.win);

/**
 * `value` with no place of the PC in it, at any depth: a `{ win, wsl }` pair that is not a picture's goes, every text reads through
 * {@link withoutPaths}. For an answer that cannot be shaped field by field (a raw procedure's, a refusal's).
 */
export const scrubbed = <T>(value: T): T => {
  if (typeof value === 'string') {
    return withoutPaths(value) as T;
  }
  if (Array.isArray(value)) {
    return value.filter((one) => !isFolderPair(one)).map(scrubbed) as T;
  }
  return isRecord(value)
    ? (Object.fromEntries(
        Object.entries(value)
          .filter(([, one]) => !isFolderPair(one))
          .map(([key, one]) => [key, scrubbed(one)]),
      ) as T)
    : value;
};
