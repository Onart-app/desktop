import { LLM_CONTEXT_FLOOR } from '@onart/contracts';

import { FIELD_LENGTHS } from './system-prompt.ts';

/*
 * The pictures of a helper call: the request's own pictures ride with the brief, each in a block named for what it is,
 * and as many as the helper's context holds. What fits is judged here, in tokens estimated from the characters and from a picture's
 * fixed size (a picture goes to the helper shrunk to the describe size), so the call never overruns the context.
 */

/**
 * The tokens one picture costs, at the size `prompt.describe` sends (1024 px on the long side): the dearest of the vision models the
 * studio runs (about 1,300), so the estimate errs towards fewer pictures.
 */
export const PICTURE_TOKENS = 1400;

/** Characters per token, for the text of a call: low enough for Ukrainian, so the estimate errs towards fewer pictures. */
const CHARS_PER_TOKEN = 3;

/** The room the answer may take: every field at its ceiling (`FIELD_LENGTHS`). */
const ANSWER_TOKENS = Math.ceil(
  (FIELD_LENGTHS.positive.maxLength +
    FIELD_LENGTHS.negative.maxLength +
    FIELD_LENGTHS.note.maxLength) /
    CHARS_PER_TOKEN,
);

/**
 * The context assumed for a server whose own is not known (an external one): twice the floor, the least in which the system prompt, a
 * picture and the answer fit together. Its own server, whose context the studio sets, is judged by that.
 */
const UNKNOWN_CONTEXT_TOKENS = LLM_CONTEXT_FLOOR * 2;

/**
 * How many pictures the helper's context leaves room for, after the call's own text (`textChars`, the system prompt and the user
 * message without pictures) and the longest answer. A server whose context is not known (an external one) is judged at
 * {@link UNKNOWN_CONTEXT_TOKENS}.
 */
export const picturesRoom = ({
  contextTokens,
  textChars,
}: {
  contextTokens?: number | undefined;
  textChars: number;
}): number => {
  const free =
    (contextTokens ?? UNKNOWN_CONTEXT_TOKENS) - ANSWER_TOKENS - textChars / CHARS_PER_TOKEN;
  return Math.max(0, Math.floor(free / PICTURE_TOKENS));
};
