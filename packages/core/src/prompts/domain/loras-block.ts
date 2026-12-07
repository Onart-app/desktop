import { LLM_CONTEXT_FLOOR } from '@onart/contracts';

import type { LoraBrief } from './lora-brief.ts';

/*
 * The `<loras>` data block of the user message: each LoRA's label, trigger words and
 * notes, numbered in the draft's order. Card text comes from the internet, so every piece goes through `neutralise`
 * and the block is a data block; the `LORAS` rule in the system prompt says it gives no orders.
 */

/** The tags the prompt and the answer use; a user's or a card's text must not forge them. */
const RESERVED_TAG =
  /<(\/?)(positive|negative|instruction|loras|think|base|start|input|reference|style)>/gi;

/** Turns a reserved tag in untrusted text into `&lt;tag>`, so a block cannot be closed from inside. */
export const neutralise = (text: string): string => text.replace(RESERVED_TAG, '&lt;$1$2>');

/**
 * How much of the helper's context the block may take: characters in all, how many LoRAs are listed (the rest are
 * guard-only), how many of those carry notes, and how many trigger words each lists.
 */
export interface LorasBudget {
  readonly chars: number;
  readonly listed: number;
  readonly notesFor: number;
  readonly triggers: number;
}

/** The figures sized for the smallest context the studio starts its own server with. */
const BASE_BUDGET: LorasBudget = { chars: 2400, listed: 8, notesFor: 4, triggers: 10 };

/**
 * The block's budget for a helper whose server runs `contextTokens` of context: the base figures once for every
 * multiple of the smallest context. A server whose context is not known (an external one) gets the base.
 */
export const lorasBudget = (contextTokens?: number): LorasBudget => {
  const times = Math.max(1, Math.floor((contextTokens ?? LLM_CONTEXT_FLOOR) / LLM_CONTEXT_FLOOR));
  return {
    chars: BASE_BUDGET.chars * times,
    listed: BASE_BUDGET.listed * times,
    notesFor: BASE_BUDGET.notesFor * times,
    triggers: BASE_BUDGET.triggers * times,
  };
};

const LABEL_MAX = 80;
const TRIGGER_MAX = 60;
/** A cut note shorter than this is dropped whole. */
const NOTES_FLOOR = 60;

const oneLine = (text: string): string => neutralise(text.replaceAll(/\s+/g, ' ').trim());

/** The trigger words of a brief as the block and the guard both read them: tidy, bounded by `budget`, never empty. */
export const triggersOf = (brief: LoraBrief, budget: LorasBudget = lorasBudget()): string[] =>
  brief.triggerWords
    .map((word) => oneLine(word).slice(0, TRIGGER_MAX).trim())
    .filter((word) => word !== '')
    .slice(0, budget.triggers);

const renderOne = (
  brief: LoraBrief,
  index: number,
  { notes, budget }: { notes: string | undefined; budget: LorasBudget },
): string => {
  const words = triggersOf(brief, budget);
  return [
    `${String(index + 1)}. ${oneLine(brief.label).slice(0, LABEL_MAX)}`,
    ...(words.length > 0 ? [`Trigger words: ${words.join(', ')}`] : []),
    ...(notes === undefined ? [] : [`Notes: ${notes}`]),
  ].join('\n');
};

const render = (
  briefs: readonly LoraBrief[],
  notes: readonly (string | undefined)[],
  budget: LorasBudget,
): string =>
  `<loras>\n${briefs.map((brief, index) => renderOne(brief, index, { notes: notes[index], budget })).join('\n')}\n</loras>`;

/** `text` cut to `max` characters at a word, with «…»; undefined when too little is left to be worth it. */
const shorten = (text: string, max: number): string | undefined => {
  if (max < NOTES_FLOOR) {
    return undefined;
  }
  const head = text.slice(0, max - 1);
  const space = head.lastIndexOf(' ');
  return `${(space > max / 2 ? head.slice(0, space) : head).trimEnd()}…`;
};

/** What one rendering of the block came to: the text, how many LoRAs it lists, and whether anything was cut. */
export interface LorasBlockInfo {
  /** The `<loras>` block, `''` without briefs. */
  readonly text: string;
  /** How many LoRAs the block lists (at most the budget's `listed`). */
  readonly listed: number;
  /** True when a LoRA was left out of the block, or a note was shortened or dropped to fit the cap. */
  readonly trimmed: boolean;
}

/**
 * The block for `briefs` with its stats. At most `budget.listed` LoRAs are listed (the rest are left to the guard,
 * which reads every brief's triggers); notes go to the first `budget.notesFor` only; over `budget.chars` characters
 * the notes are shortened from the last listed LoRA back (dropped when little is left); trigger words are never cut.
 */
export function lorasBlockInfo(
  allBriefs: readonly LoraBrief[],
  budget: LorasBudget = lorasBudget(),
): LorasBlockInfo {
  const briefs = allBriefs.slice(0, budget.listed);
  if (briefs.length === 0) {
    return { text: '', listed: 0, trimmed: false };
  }
  const notes = briefs.map((brief, index) =>
    index < budget.notesFor && brief.notes !== undefined && brief.notes.trim() !== ''
      ? oneLine(brief.notes)
      : undefined,
  );
  const full = [...notes];
  for (let index = briefs.length - 1; index >= 0; index -= 1) {
    const excess = render(briefs, notes, budget).length - budget.chars;
    const note = notes[index];
    if (excess <= 0) {
      break;
    }
    if (note !== undefined) {
      notes[index] = shorten(note, note.length - excess);
    }
  }
  return {
    text: render(briefs, notes, budget),
    listed: briefs.length,
    trimmed: allBriefs.length > briefs.length || notes.some((note, at) => note !== full[at]),
  };
}

/** The block for `briefs`, or `''` when there are none; see {@link lorasBlockInfo}. */
export const renderLorasBlock = (
  briefs: readonly LoraBrief[],
  budget: LorasBudget = lorasBudget(),
): string => lorasBlockInfo(briefs, budget).text;
