/** Where `splitCommandLine` stands: the arguments done, the one being read, and the quote it is inside of. */
interface Reading {
  readonly args: string[];
  current: string;
  started: boolean;
  quote: '"' | "'" | undefined;
}

/** One character outside a quote: a blank ends the argument, a quote opens one, anything else joins it. */
function bare(state: Reading, char: string): void {
  if (/\s/.test(char)) {
    if (state.started) {
      state.args.push(state.current);
      state.current = '';
      state.started = false;
    }
    return;
  }
  state.started = true;
  if (char === '"' || char === "'") {
    state.quote = char;
  } else {
    state.current += char;
  }
}

/** One character inside a quote; returns how many characters it used (`\"` inside `"…"` is two). */
function quoted(state: Reading, char: string, next: string | undefined): number {
  if (char === state.quote) {
    state.quote = undefined;
    return 1;
  }
  if (state.quote === '"' && char === '\\' && next === '"') {
    state.current += '"';
    return 2;
  }
  state.current += char;
  return 1;
}

/**
 * Splits the text of an `onart` command into the arguments a shell would give it, without a shell: blanks separate, `'…'` is
 * literal, `"…"` groups and takes `\"` for a quote (any other backslash stays, so a Windows path is typed as it is). An argument
 * with a `&`, `|`, `%` or `^` needs no escaping: no shell reads it. A leading `onart` is dropped.
 * @throws {RangeError} for a quote that is never closed.
 */
export function splitCommandLine(text: string): string[] {
  const state: Reading = { args: [], current: '', started: false, quote: undefined };
  for (let index = 0; index < text.length;) {
    const char = text[index] ?? '';
    if (state.quote === undefined) {
      bare(state, char);
      index += 1;
    } else {
      index += quoted(state, char, text[index + 1]);
    }
  }
  if (state.quote !== undefined) {
    throw new RangeError(`The command has a ${state.quote} that is never closed`);
  }
  if (state.started) {
    state.args.push(state.current);
  }
  const { args } = state;
  return args[0]?.toLowerCase() === 'onart' ? args.slice(1) : args;
}
