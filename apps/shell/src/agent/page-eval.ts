/**
 * Code the agent runs in the page (`POST /eval`) or in main (`POST /eval-main`).
 * `code` is a function body by default (it may `await` and must `return` its value), or one
 * expression with `mode: "expression"` (amendment 12). The result always comes back as
 * `{ type, value }` through one replacer, so `undefined`, BigInt, functions, DOM nodes and circular
 * values cannot break the parse (the page serializes inside the page: Vue proxies do not clone).
 */
import { messageOf } from './respond.ts';
import { asRecord, textOf } from './values.ts';

/** Whether `code` is a function body or a single expression. */
export type EvalMode = 'body' | 'expression';

/** The error a run threw. */
export interface ThrownError {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
}

/** What a run came to: a value (or `undefined`), or what it threw. */
export type EvalOutcome =
  | { readonly kind: 'value'; readonly value: unknown }
  | { readonly kind: 'undefined' }
  | { readonly kind: 'threw'; readonly error: ThrownError };

/** The longest serialized result accepted, in characters. */
const MAX_RESULT_CHARS = 1_000_000;

/**
 * Source text of `createReplacer()`, shared by the page script and main so both treat values alike:
 * BigInt as `"123n"`, functions and symbols as text, DOM nodes and Maps by name, Errors as objects,
 * and a value that contains its own ancestor as `"[Circular]"`.
 */
const REPLACER_SOURCE = `
function createReplacer() {
  const ancestors = [];
  return function replacer(key, value) {
    if (typeof value === 'bigint') return String(value) + 'n';
    if (typeof value === 'function') return '[Function ' + (value.name || 'anonymous') + ']';
    if (typeof value === 'symbol') return String(value);
    if (typeof value !== 'object' || value === null) return value;
    if (typeof Node !== 'undefined' && value instanceof Node) {
      return '[' + value.nodeName + (value.id ? '#' + value.id : '') + ']';
    }
    if (value instanceof Map) return '[Map(' + value.size + ')]';
    if (value instanceof Set) return '[Set(' + value.size + ')]';
    if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) ancestors.pop();
    if (ancestors.includes(value)) return '[Circular]';
    ancestors.push(value);
    return value;
  };
}`;

/** The function body of a run: the code itself, or `return (code)` for an expression. */
const bodyOf = (code: string, mode: EvalMode): string =>
  mode === 'expression' ? `return (\n${code}\n);` : code;

/**
 * The script `executeJavaScript` runs: an async IIFE that runs the code, serializes the result with
 * the shared replacer and answers a JSON string `{ t: 'value' | 'undefined' | 'threw', ... }`.
 */
const pageScript = (code: string, mode: EvalMode): string => `(async () => {
${REPLACER_SOURCE}
const text = (error) => ({
  name: String((error && error.name) || 'Error'),
  message: String((error && error.message) || error),
  stack: error && error.stack ? String(error.stack) : undefined,
});
try {
  const result = await (async () => {
${bodyOf(code, mode)}
  })();
  return JSON.stringify({ t: result === undefined ? 'undefined' : 'value', v: result }, createReplacer());
} catch (error) {
  return JSON.stringify({ t: 'threw', error: text(error) });
}
})()`;

/** The name, message and stack of anything thrown; an Error from another realm (the page) is told by its shape. */
const asThrown = (error: unknown): ThrownError => {
  const { name, message, stack } = asRecord(error);
  if (typeof message !== 'string') return { name: 'Error', message: String(error) };
  return {
    name: textOf(name, 'Error'),
    message,
    ...(typeof stack === 'string' ? { stack } : {}),
  };
};

interface Wire {
  readonly t?: unknown;
  readonly v?: unknown;
  readonly error?: unknown;
}

const threw = (name: string, message: string): EvalOutcome => ({
  kind: 'threw',
  error: { name, message },
});

const parseWire = (raw: string): Wire => {
  try {
    return JSON.parse(raw) as Wire;
  } catch (error) {
    return { t: 'threw', error };
  }
};

const outcomeOf = (wire: Wire): EvalOutcome => {
  if (wire.t === 'undefined') return { kind: 'undefined' };
  if (wire.t === 'value') return { kind: 'value', value: wire.v };
  return { kind: 'threw', error: asThrown(wire.error ?? 'unknown') };
};

/** Turns the JSON string the page script answered into an outcome. */
export const readPageResult = (raw: unknown): EvalOutcome => {
  if (typeof raw !== 'string') return threw('Error', 'the page answered no JSON text');
  if (raw.length > MAX_RESULT_CHARS) {
    const size = `${String(raw.length)} characters, more than ${String(MAX_RESULT_CHARS)}`;
    return threw('RangeError', `the result is ${size}`);
  }
  return outcomeOf(parseWire(raw));
};

/**
 * The error a script that does not parse would throw, found by compiling it here without running it. In the page such a
 * script makes `executeJavaScript` reject with a text that says only that it failed to execute.
 */
const syntaxError = (code: string, mode: EvalMode): ThrownError | undefined => {
  try {
    new AsyncFunction(bodyOf(code, mode));
    return undefined;
  } catch (error) {
    return asThrown(error);
  }
};

/**
 * Runs `code` in the page through `execute` (`executeJavaScript`); a rejection is a thrown error. Code that does not
 * parse answers its syntax error and never reaches the page.
 */
export const runInPage = async (
  execute: (script: string) => Promise<unknown>,
  code: string,
  mode: EvalMode,
): Promise<EvalOutcome> => {
  const broken = syntaxError(code, mode);
  if (broken !== undefined) return { kind: 'threw', error: broken };
  try {
    return readPageResult(await execute(pageScript(code, mode)));
  } catch (error) {
    return { kind: 'threw', error: asThrown(error) };
  }
};

type AsyncFunctionConstructor = new (
  ...args: string[]
) => (...values: unknown[]) => Promise<unknown>;

const AsyncFunction = (
  Object.getPrototypeOf(async function marker() {
    await Promise.resolve();
  }) as { readonly constructor: AsyncFunctionConstructor }
).constructor;
const SyncFunction = Function as unknown as new (...args: string[]) => () => unknown;

/** Runs `code` in main as an async function of `ctx`; the value goes through the shared replacer. */
export const runInMain = async (
  context: unknown,
  code: string,
  mode: EvalMode,
): Promise<EvalOutcome> => {
  try {
    const value = await new AsyncFunction('ctx', bodyOf(code, mode))(context);
    if (value === undefined) return { kind: 'undefined' };
    const replacer = new SyncFunction(`${REPLACER_SOURCE}\nreturn createReplacer();`)() as (
      this: unknown,
      key: string,
      value: unknown,
    ) => unknown;
    return readPageResult(JSON.stringify({ t: 'value', v: value }, replacer));
  } catch (error) {
    return { kind: 'threw', error: asThrown(error) };
  }
};

/** The outcome of racing a promise against a timer. */
export type Settled<T> =
  { readonly timedOut: false; readonly value: T } | { readonly timedOut: true };

/** Waits for `work` for at most `ms`; the work itself cannot be cancelled and runs on. */
export const settleWithin = <T>(work: Promise<T>, ms: number): Promise<Settled<T>> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      resolve({ timedOut: true });
    }, ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve({ timedOut: false, value });
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(messageOf(error)));
      },
    );
  });
