import { splitTriggerWords } from '@onart/contracts';

/** What a trigger source may hold. */
export type HubTriggerSource = 'card' | 'readme' | 'examples';

/** The words a repo gives and the source that gave them; `source` is null when none did. */
export interface HubTriggers {
  readonly words: string[];
  readonly source: HubTriggerSource | null;
}

/** README and examples are heuristics, so they are capped hard; the card is explicit and gets a looser cap. */
const HEURISTIC = { words: 8, length: 60 } as const;
const CARD = { words: 16, length: 200 } as const;

/** Quotes around a candidate, and quotes or full stops after it. */
const EDGES = /^["'`“”‘’]+|["'`“”‘’.]+$/g;

/** Trims a candidate: surrounding quotes and a trailing full stop go. Empty when nothing is left. */
const clean = (word: string): string => word.trim().replaceAll(EDGES, '').trim();

/** Distinct, cleaned words within a cap, in order. */
function capped(words: readonly string[], cap: { words: number; length: number }): string[] {
  const out: string[] = [];
  for (const raw of words) {
    const word = clean(raw);
    if (word !== '' && word.length <= cap.length && !out.includes(word)) {
      out.push(word);
    }
  }
  return out.slice(0, cap.words);
}

/** The text between backticks, each span separately. */
const backticked = (text: string): string[] =>
  [...text.matchAll(/`([^`]+)`/g)].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));

/** The text between double quotes (straight or curly), each span separately. */
const doubleQuoted = (text: string): string[] =>
  [...text.matchAll(/"([^"]+)"|“([^”]+)”/g)].flatMap((match) => {
    const found = match[1] ?? match[2];
    return found === undefined ? [] : [found];
  });

/** `trigger word(s) / phrase(s) / token(s) / keyword(s)` then a colon (ASCII or full-width). */
const LABELLED = /\btrigger[\s_-]*(?:word|phrase|token|keyword)s?\b[^:：\n]*[:：]\s*(.*)$/i;
/** `use` or `include` a quoted word, then `to trigger` or `in your prompt`. */
const INSTRUCTED =
  /\b(?:use|include)\b[^.\n]*?(?:`[^`]+`|"[^"]+"|“[^”]+”)[^.\n]*?\b(?:to trigger|in your prompt|in the prompt)\b/i;

/** The words a README line gives, or none. */
function wordsOfLine(rawLine: string): string[] {
  const line = rawLine.replaceAll('*', '');
  const labelled = LABELLED.exec(line)?.[1];
  if (labelled !== undefined) {
    const ticks = backticked(labelled);
    return ticks.length > 0 ? ticks : splitTriggerWords(labelled);
  }
  if (INSTRUCTED.test(line)) {
    const ticks = backticked(line);
    return ticks.length > 0 ? ticks : doubleQuoted(line);
  }
  return [];
}

/**
 * The trigger words a README states, from the first line that gives any: `Trigger word(s): …` (the backticked tokens
 * of the rest, else the rest split at commas) or `use "x" to trigger …`. At most 8 words of 60 characters.
 * `readme` is plain text, as {@link plainText} writes it.
 */
export function readmeTriggers(readme: string): string[] {
  for (const line of readme.split('\n')) {
    const words = capped(wordsOfLine(line), HEURISTIC);
    if (words.length > 0) {
      return words;
    }
  }
  return [];
}

/** The first comma segment of a prompt. */
const firstSegment = (prompt: string): string => prompt.split(',')[0]?.trim() ?? '';

/** The segment that at least two prompts begin with: the most common, a tie going to the first seen (case ignored). */
function sharedStart(segments: readonly string[]): string | undefined {
  const counts = new Map<string, { count: number; first: string }>();
  for (const segment of segments) {
    const key = segment.toLowerCase();
    const seen = counts.get(key);
    counts.set(key, { count: (seen?.count ?? 0) + 1, first: seen?.first ?? segment });
  }
  const shared = [...counts.values()].filter((entry) => entry.count >= 2);
  return (
    shared.reduce(
      (best, entry) => (entry.count > best.count ? entry : best),
      shared[0] ?? { count: 0, first: '' },
    ).first || undefined
  );
}

/**
 * The trigger a repo's widget examples share: the first comma segment that at least two prompts begin with (the
 * most common one; a tie goes to the first seen), compared ignoring letter case. A single prompt gives its first
 * segment only when that is one token holding a digit or an underscore (`l3n0v0`), since otherwise it is just a
 * sentence. Prompts are the real ones (no `-`).
 */
export function exampleTriggers(prompts: readonly string[]): string[] {
  const segments = prompts.map(firstSegment).filter((segment) => segment !== '');
  if (segments.length === 1) {
    const only = segments[0] ?? '';
    return /^\S+$/.test(only) && /[\d_]/.test(only) ? capped([only], HEURISTIC) : [];
  }
  const shared = sharedStart(segments);
  return shared === undefined ? [] : capped([shared], HEURISTIC);
}

/**
 * The trigger words of a Hugging Face repo, the first source that has any: the card's
 * `instance_prompt` split at commas (`card`, explicit), the README's own statement (`readme`), the prompt start the
 * widget examples share (`examples`). The README and examples are heuristics, so the LoRA file's own header, which
 * the catalog reads, ranks above them.
 */
export function deriveHubTriggers(input: {
  instancePrompt?: string | undefined;
  /** The README as plain text. */
  readme?: string | undefined;
  /** The widget prompts that say something. */
  widgetPrompts: readonly string[];
}): HubTriggers {
  const card = capped(splitTriggerWords(input.instancePrompt ?? ''), CARD);
  if (card.length > 0) {
    return { words: card, source: 'card' };
  }
  const readme = readmeTriggers(input.readme ?? '');
  if (readme.length > 0) {
    return { words: readme, source: 'readme' };
  }
  const examples = exampleTriggers(input.widgetPrompts);
  return examples.length > 0
    ? { words: examples, source: 'examples' }
    : { words: [], source: null };
}
