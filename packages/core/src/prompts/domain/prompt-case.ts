import type { PromptCorrectInput } from '@onart/contracts';

/**
 * What the prompt helper does with a request: `mode` is whether the positive
 * prompt is written from a brief (`create`) or edited (`edit`); `negative` is `closed` (not sent,
 * never touched), `new` (written from scratch) or `edit` (the given one is edited). `area` marks a request that
 * changes a base picture (an area of it or the whole): its text is the «Ділянка» kind's, and `mode` still says which blocks the message holds;
 * `remove` marks one that writes what fills a removed object's area (the remove kind's text).
 */
export interface PromptCase {
  readonly mode: 'create' | 'edit';
  readonly negative: 'closed' | 'new' | 'edit';
  readonly area?: true;
  readonly remove?: true;
}

const blank = (text: string | undefined): boolean => (text ?? '').trim() === '';

/**
 * Works the case out from the input alone: a blank positive (whitespace counts as blank) is
 * `create`, with text it is `edit`; an absent negative is `closed`, a blank one `new`, one with
 * text `edit`; a request whose pictures hold a base (the picture the model edits by instruction, with or without a painted area), or that
 * names an area kind, is an `area` request, and the kind `remove` makes it a `remove` one.
 */
export const promptCase = (
  input: Pick<PromptCorrectInput, 'positive' | 'negative' | 'pictures' | 'areaKind'>,
): PromptCase => ({
  mode: blank(input.positive) ? 'create' : 'edit',
  negative: input.negative === undefined ? 'closed' : blank(input.negative) ? 'new' : 'edit',
  ...(input.areaKind !== undefined || input.pictures?.some(({ role }) => role === 'base') === true
    ? { area: true as const }
    : {}),
  ...(input.areaKind === 'remove' ? { remove: true as const } : {}),
});

/** The prompt kind (the text of «Промти») a case runs with: `remove` or `area` for a request that changes a base, else its mode. */
export const promptKindOf = (
  kind: Pick<PromptCase, 'mode' | 'area' | 'remove'>,
): 'create' | 'edit' | 'area' | 'remove' =>
  kind.remove === true ? 'remove' : kind.area === true ? 'area' : kind.mode;
