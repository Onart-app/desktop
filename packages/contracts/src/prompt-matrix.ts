import { MAX_SEEDS_PER_REQUEST, planSeeds } from './request.ts';

import type { Seeds } from './request.ts';

/**
 * The most frames one act of an agent (`onart run --expand`, MCP `generate`) may ask for, and the most the panel sends with no
 * question: the combinations of a matrix prompt times the seeds of each. It is a request's own seed limit.
 */
export const MAX_ACT_FRAMES = MAX_SEEDS_PER_REQUEST;

/**
 * A group of a matrix prompt: a `{` , at least one `|` and a `}` with no brace inside. A prompt with plain braces and no `|`
 * (`{a}`, `{"k": 1}`) has no group and stays text, as does a group holding a double quote (`{"a":"x|y"}`). Nesting is not a
 * group: `{a|{b|c}}` has only `{b|c}`.
 */
const GROUP = /\{([^{}|]*(?:\|[^{}|]*)+)\}/g;

/** The prompt cut at its groups: the text between them (`literals`, one more than `groups`) and the options of each group. */
function parts(prompt: string): { literals: string[]; groups: string[][] } {
  const literals: string[] = [];
  const groups: string[][] = [];
  let last = 0;
  for (const match of prompt.matchAll(GROUP)) {
    if (match[1]?.includes('"')) {
      continue; // a JSON-like group stays text: its braces are not lost
    }
    literals.push(prompt.slice(last, match.index));
    groups.push((match[1] ?? '').split('|'));
    last = match.index + match[0].length;
  }
  literals.push(prompt.slice(last));
  return { literals, groups };
}

/** Runs of spaces and tabs as one space, none at either end; newlines stay. */
const tidySpaces = (text: string): string => text.replace(/[ \t]+/g, ' ').replace(/^ | $/g, '');

/** The combinations of `groups`: the product of their options, 1 for none. */
const combinations = (groups: readonly string[][]): number =>
  groups.reduce((size, options) => size * options.length, 1);

/** How many prompts {@link expandMatrix} gives: 1 for a prompt with no group. */
export const matrixSize = (prompt: string): number => combinations(parts(prompt).groups);

/**
 * Expands `{a|b}` groups into one prompt per combination: `a {red|blue} {cube|ball}` gives four, the first group
 * changing slowest. An option is substituted exactly as typed (so `cat{| in a hat}` keeps its space); an empty one stays an option.
 * A prompt that had a group then has its runs of spaces and tabs collapsed to one space and its ends trimmed of them, newlines
 * stay: `a { red | blue } cube` gives `a red cube`. A prompt with no group gives itself untouched, double spaces included.
 * @param limit the most combinations built: an agent's act keeps {@link MAX_ACT_FRAMES}, the panel passes no ceiling (`Number.POSITIVE_INFINITY`): its question with the count is its only guard.
 * @throws {RangeError} when the combinations are more than `limit`: they could never be sent, so none are built.
 */
export function expandMatrix(prompt: string, limit = MAX_ACT_FRAMES): string[] {
  const { literals, groups } = parts(prompt);
  const size = combinations(groups);
  if (size > limit) {
    throw new RangeError(
      `The matrix has ${String(size)} combinations; one act takes at most ${String(limit)} frames`,
    );
  }
  let expanded = [literals[0] ?? ''];
  groups.forEach((options, index) => {
    const tail = literals[index + 1] ?? '';
    expanded = expanded.flatMap((head) => options.map((option) => head + option + tail));
  });
  return groups.length === 0 ? expanded : expanded.map(tidySpaces);
}

/**
 * The seeds every combination of one act uses, as a list, so they compare fairly: a list stays (duplicates dropped, as the
 * studio reads it), a range is spelled out, and a count or nothing (one) is drawn here with `draw` — the studio would draw a different
 * set for each request. `draw` gives a seed: a non-negative 31-bit integer.
 */
export function sharedSeeds(seeds: Seeds | undefined, draw: () => number): number[] {
  const plan = planSeeds(seeds);
  if (plan.kind === 'given') {
    return [...plan.seeds];
  }
  const drawn = new Set<number>();
  while (drawn.size < plan.count) {
    drawn.add(draw());
  }
  return [...drawn];
}
