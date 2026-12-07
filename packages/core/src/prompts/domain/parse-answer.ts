import type { PromptCorrection } from '@onart/contracts';

/** What a reply held: the prompts and the note, or one human line on why it cannot be used. */
export type ParsedCorrection =
  | { readonly ok: true; readonly correction: PromptCorrection }
  | { readonly ok: false; readonly reason: string };

const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';
/** Fewer words than this is no prompt but a remark (a refusal, a question): a bare reply that short is refused. */
const BARE_MIN_WORDS = 12;

/** The text of the LAST `<tag>…</tag>` pair in `text`, trimmed; undefined when there is none. */
const lastBlock = (text: string, tag: string): string | undefined => {
  const close = text.lastIndexOf(`</${tag}>`);
  if (close < 0) {
    return undefined;
  }
  const open = text.lastIndexOf(`<${tag}>`, close);
  if (open < 0) {
    return undefined;
  }
  return text.slice(open + tag.length + 2, close).trim();
};

/** The JSON object between the first `{` and the last `}` (a code fence or a word around it is tolerated), or undefined. */
const jsonObject = (text: string): Record<string, unknown> | undefined => {
  const open = text.indexOf('{');
  const close = text.lastIndexOf('}');
  if (open < 0 || close <= open) {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text.slice(open, close + 1));
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
};

const text = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() : undefined;

/** The result with `negative` only when asked and `note` only when the reply had a non-blank one. */
const correctionOf = (
  positive: string,
  negative: string | undefined,
  note: string | undefined,
): PromptCorrection => ({
  positive,
  ...(negative === undefined ? {} : { negative }),
  ...(note === undefined || note === '' ? {} : { note }),
});

/** A field read off the reply: `undefined` when the reply has no such field. */
type Field = (name: 'positive' | 'negative' | 'note') => string | undefined;

/** The correction a reply's fields make, or the failure when the asked negative is missing. */
const fromFields = (field: Field, positive: string, asked: boolean): ParsedCorrection => {
  const negative = asked ? field('negative') : undefined;
  if (asked && negative === undefined) {
    return { ok: false, reason: 'the answer has no negative prompt' };
  }
  return { ok: true, correction: correctionOf(positive, negative, field('note')) };
};

/** A bare paragraph is a prompt only when the negative was not asked, it is not broken JSON and it is long enough. */
const isBarePrompt = (answer: string, asked: boolean): boolean =>
  !asked && !answer.startsWith('{') && answer.split(/\s+/).filter(Boolean).length >= BARE_MIN_WORDS;

/**
 * Reads a model's reply, after the last `</think>` (a reasoning model's visible thinking is never the
 * answer), in three ways, the first that fits wins:
 * 1. the JSON object the system prompt asks for, `{ positive, negative?, note? }`;
 * 2. the older tagged blocks, the last `<positive>…</positive>` and `<negative>…</negative>`;
 * 3. only when the negative was not asked: the whole reply as a bare prompt, if it has at least
 *    `BARE_MIN_WORDS` words (a small model that drops the format still wrote the paragraph; a short
 *    remark — a refusal, a question — is not a prompt, and a reply that starts as JSON but does not
 *    parse is broken, not a prompt with braces in it).
 * A reply cut off inside `<think>`, with no prompt, or (when asked) with no negative is a failure. A
 * field may be empty here: the caller decides which empty field is acceptable. A negative that was not
 * asked is dropped even if the reply carries one, so the result has no `negative` key then.
 */
export const parseCorrection = (
  reply: string,
  { negative: asked }: { negative: boolean },
): ParsedCorrection => {
  if (reply.lastIndexOf(THINK_OPEN) > reply.lastIndexOf(THINK_CLOSE)) {
    return { ok: false, reason: 'the answer ends inside the model’s thinking' };
  }
  const thinkEnd = reply.lastIndexOf(THINK_CLOSE);
  const answer = (thinkEnd < 0 ? reply : reply.slice(thinkEnd + THINK_CLOSE.length)).trim();

  const json = jsonObject(answer);
  const jsonPositive = text(json?.positive);
  if (json !== undefined && jsonPositive !== undefined) {
    return fromFields((name) => text(json[name]), jsonPositive, asked);
  }
  const tagged = lastBlock(answer, 'positive');
  if (tagged !== undefined) {
    return fromFields((name) => lastBlock(answer, name), tagged, asked);
  }
  if (isBarePrompt(answer, asked)) {
    return { ok: true, correction: correctionOf(answer, undefined, undefined) };
  }
  return { ok: false, reason: 'the answer has no prompt' };
};
