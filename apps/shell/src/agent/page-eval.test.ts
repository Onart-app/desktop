import vm from 'node:vm';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { readPageResult, runInMain, runInPage, settleWithin } from './page-eval.ts';

import type { EvalMode, EvalOutcome } from './page-eval.ts';

afterEach(() => {
  vi.useRealTimers();
});

/** Runs the real page script in a bare V8 context that stands in for the page (no DOM). */
const inPage = (
  code: string,
  mode: EvalMode = 'body',
  globals: object = {},
): Promise<EvalOutcome> => {
  const context = vm.createContext({ ...globals });
  return runInPage((script) => vm.runInContext(script, context) as Promise<unknown>, code, mode);
};

describe('page eval: what comes back', () => {
  it('returns a value, and tells `undefined` from null', async () => {
    expect(await inPage('return { a: [1, 2], b: "x" }')).toEqual({
      kind: 'value',
      value: { a: [1, 2], b: 'x' },
    });
    expect(await inPage('return null')).toEqual({ kind: 'value', value: null });
    expect(await inPage('return undefined')).toEqual({ kind: 'undefined' });
    expect(await inPage('const x = 1')).toEqual({ kind: 'undefined' });
  });

  it('awaits promises in the body', async () => {
    expect(await inPage('await null; return await Promise.resolve(7)')).toEqual({
      kind: 'value',
      value: 7,
    });
  });

  it('takes one expression with mode "expression", even with a trailing line comment', async () => {
    expect(await inPage('1 + 2 // sum', 'expression')).toEqual({ kind: 'value', value: 3 });
    // The same text as a body has no return, so it is undefined: the mode is what the caller states.
    expect(await inPage('1 + 2', 'body')).toEqual({ kind: 'undefined' });
  });

  it('writes BigInt, functions, symbols and Maps as text instead of breaking the parse', async () => {
    const outcome = await inPage(
      'return { big: 12345678901234567890n, fn: function named() {}, sym: Symbol("s"), map: new Map([[1, 2]]), set: new Set([1]) }',
    );
    expect(outcome).toEqual({
      kind: 'value',
      value: {
        big: '12345678901234567890n',
        fn: '[Function named]',
        sym: 'Symbol(s)',
        map: '[Map(1)]',
        set: '[Set(1)]',
      },
    });
  });

  it('marks a circular reference and keeps a shared (non-circular) one whole', async () => {
    const outcome = await inPage(
      'const a = { name: "a" }; a.self = a; const shared = { v: 1 }; return { a, one: shared, two: shared }',
    );
    expect(outcome).toEqual({
      kind: 'value',
      value: { a: { name: 'a', self: '[Circular]' }, one: { v: 1 }, two: { v: 1 } },
    });
  });

  it('turns an Error value into its name, message and stack', async () => {
    const outcome = await inPage('return new RangeError("too far")');
    expect(outcome.kind).toBe('value');
    expect(outcome.kind === 'value' && outcome.value).toMatchObject({
      name: 'RangeError',
      message: 'too far',
    });
  });

  it('reports a throw as the error, with name, message and stack', async () => {
    const outcome = await inPage('throw new TypeError("boom")');
    expect(outcome.kind).toBe('threw');
    expect(outcome.kind === 'threw' && outcome.error).toMatchObject({
      name: 'TypeError',
      message: 'boom',
    });
    expect(await inPage('throw "plain string"')).toMatchObject({
      kind: 'threw',
      error: { message: 'plain string' },
    });
  });

  it('answers the syntax error itself without sending the code to the page (the page only says the script failed to execute)', async () => {
    const execute = vi.fn(() =>
      Promise.reject(
        new Error('Script failed to execute, this normally means an error was thrown.'),
      ),
    );
    const outcome = await runInPage(execute, 'const a = ;', 'body');
    expect(execute).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      kind: 'threw',
      error: {
        name: 'SyntaxError',
        message: expect.stringContaining('Unexpected token') as string,
      },
    });
  });

  it('reports a value whose toJSON throws, instead of failing the request', async () => {
    const outcome = await inPage('return { toJSON() { throw new Error("no json") } }');
    expect(outcome).toMatchObject({ kind: 'threw', error: { message: 'no json' } });
  });

  it("refuses a result that is not the page script's text, and one that is too large", () => {
    expect(readPageResult(42)).toMatchObject({ kind: 'threw' });
    expect(readPageResult('not json')).toMatchObject({ kind: 'threw' });
    expect(readPageResult('x'.repeat(1_000_001))).toMatchObject({
      kind: 'threw',
      error: { name: 'RangeError' },
    });
  });
});

describe('main eval', () => {
  it('gets ctx, awaits, and serializes the same way', async () => {
    expect(await runInMain({ answer: 42 }, 'return ctx.answer', 'body')).toEqual({
      kind: 'value',
      value: 42,
    });
    expect(await runInMain({}, 'ctx.x = 1; return ctx', 'expression')).toMatchObject({
      kind: 'threw',
    });
    expect(await runInMain({ n: 2n }, 'return { n: ctx.n }', 'body')).toEqual({
      kind: 'value',
      value: { n: '2n' },
    });
    expect(await runInMain({}, 'return undefined', 'body')).toEqual({ kind: 'undefined' });
    expect(await runInMain({}, 'const c = {}; c.c = c; return c', 'body')).toEqual({
      kind: 'value',
      value: { c: '[Circular]' },
    });
  });

  it('reports a throw and a syntax error', async () => {
    expect(await runInMain({}, 'throw new Error("x")', 'body')).toMatchObject({
      kind: 'threw',
      error: { message: 'x' },
    });
    expect(await runInMain({}, 'return (', 'body')).toMatchObject({
      kind: 'threw',
      error: { name: 'SyntaxError' },
    });
  });
});

describe('settleWithin', () => {
  it('answers the value when the work settles first', async () => {
    expect(await settleWithin(Promise.resolve(3), 1000)).toEqual({ timedOut: false, value: 3 });
  });

  it('answers timedOut when the work never settles, and passes a rejection on', async () => {
    vi.useFakeTimers();
    const never = settleWithin(new Promise<number>(() => undefined), 500);
    await vi.advanceTimersByTimeAsync(500);
    expect(await never).toEqual({ timedOut: true });
    await expect(settleWithin(Promise.reject(new Error('bad')), 500)).rejects.toThrow('bad');
  });
});
