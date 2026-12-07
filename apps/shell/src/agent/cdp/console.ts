/**
 * The page's console as a ring of entries: `Runtime.consoleAPICalled`,
 * `Runtime.exceptionThrown` and `Log.entryAdded` (failed network loads, browser warnings). Vue's
 * warnings arrive as `console.warn`, so they are in. Pure mapping; `session.ts` feeds the events.
 */
import { createRing } from '../ring.ts';
import { asRecord, fieldOf, firstText, listOf, textOf } from '../values.ts';

import type { Ring } from '../ring.ts';

/** The levels of an entry, quietest first. */
export const CONSOLE_LEVELS = ['debug', 'log', 'info', 'warning', 'error'] as const;

/** One level of {@link CONSOLE_LEVELS}. */
export type ConsoleLevel = (typeof CONSOLE_LEVELS)[number];

/** One console entry without its `seq` and `ts` (the ring adds them). */
export interface ConsoleEntry {
  readonly level: ConsoleLevel;
  readonly text: string;
  /** `url:line` of the call, or undefined. */
  readonly source?: string;
}

/** How many entries the console ring keeps. */
const CONSOLE_RING_CAP = 1000;

/** The level of an entry as a rank, so `warning` can mean «warning and worse». */
export const levelRank = (level: ConsoleLevel): number => CONSOLE_LEVELS.indexOf(level);

const API_LEVELS: Readonly<Record<string, ConsoleLevel>> = {
  debug: 'debug',
  log: 'log',
  info: 'info',
  warning: 'warning',
  error: 'error',
  assert: 'error',
};

const LOG_LEVELS: Readonly<Record<string, ConsoleLevel>> = {
  verbose: 'debug',
  info: 'info',
  warning: 'warning',
  error: 'error',
};

/** The text of one console argument (a protocol remote object). */
const remoteText = (arg: Record<string, unknown>): string => {
  const { value } = arg;
  if (typeof value === 'string') return value;
  if (value !== undefined) return JSON.stringify(value);
  return firstText(arg.unserializableValue, arg.description, arg.type);
};

/** `url:line` (1-based) of a call frame, exception or log entry; undefined without a url. */
const sourceOf = (where: unknown): string | undefined => {
  const url = textOf(fieldOf(where, 'url'));
  const line = fieldOf(where, 'lineNumber');
  if (url === '') return undefined;
  return typeof line === 'number' ? `${url}:${String(line + 1)}` : url;
};

const entry = (level: ConsoleLevel, text: string, source: string | undefined): ConsoleEntry => ({
  level,
  text,
  ...(source === undefined ? {} : { source }),
});

const fromApiCall = (params: unknown): ConsoleEntry => {
  const frames = listOf(fieldOf(fieldOf(params, 'stackTrace'), 'callFrames'));
  const text = listOf(fieldOf(params, 'args'))
    .map((arg) => remoteText(asRecord(arg)))
    .join(' ');
  const level = API_LEVELS[textOf(fieldOf(params, 'type'))] ?? 'log';
  return entry(level, text, sourceOf(frames[0]));
};

const fromException = (params: unknown): ConsoleEntry => {
  const details = fieldOf(params, 'exceptionDetails');
  const described = fieldOf(fieldOf(details, 'exception'), 'description');
  return entry('error', firstText(described, fieldOf(details, 'text')), sourceOf(details));
};

const fromLogEntry = (params: unknown): ConsoleEntry | undefined => {
  const logged = fieldOf(params, 'entry');
  const source = textOf(fieldOf(logged, 'source'));
  // `console-api` entries repeat what `Runtime.consoleAPICalled` already told (live: one entry per call).
  if (source === 'console-api') return undefined;
  const level = LOG_LEVELS[textOf(fieldOf(logged, 'level'))] ?? 'info';
  return entry(level, `${source}: ${textOf(fieldOf(logged, 'text'))}`, sourceOf(logged));
};

/** The console entry a protocol event stands for, or undefined for an event that is not one. */
export const consoleEntryOf = (method: string, params: unknown): ConsoleEntry | undefined => {
  if (method === 'Runtime.consoleAPICalled') return fromApiCall(params);
  if (method === 'Runtime.exceptionThrown') return fromException(params);
  if (method === 'Log.entryAdded') return fromLogEntry(params);
  return undefined;
};

/** A fresh console ring. */
export const createConsoleRing = (now?: () => number): Ring<ConsoleEntry> =>
  createRing<ConsoleEntry>(CONSOLE_RING_CAP, now);
