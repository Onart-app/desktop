import type { FitCard } from '../../lib/index.ts';
import type { IconName } from '../icons/registry.ts';

/** One fact of the card's second line: its icon, its word and its place in the row's order (`slot`, from 1). Every tag is an icon and its word. */
export interface CatalogFact {
  icon: IconName;
  text: string;
  /** What a hover says: the fact's name and its whole value, «Розробник: Black Forest Labs» (the row may cut the value). */
  hint?: string | undefined;
  /** The fact's place in the row's order, from 1, and the key of its test id; a missing fact takes no room. */
  slot: number;
}

/**
 * What the card's first line shows at its right: how popular the model is. A key that is present, with a value, is a mark in the row; a `null` value or an absent key takes
 * no room.
 */
export interface CatalogStats {
  likes?: string | null | undefined;
  downloads?: string | null | undefined;
}

/** How serious a mark is: green is good, orange a model with a cost, red one that fails, quiet a note; none is the white of the studio's own advice (the crown). */
export type MarkTone = 'ok' | 'warn' | 'bad' | 'quiet';

/** One mark beside the name of a card or a page: an icon with its tooltip («Рекомендує студія», «Швидко: влазить у VRAM»), coloured by its tone. */
export interface HeadMark {
  icon: IconName;
  label: string;
  tone?: MarkTone | undefined;
  /** A fit mark that knows its numbers: the figures of the card its hover shows (`fitCard`); the mark is then drawn by `c-fit-mark`, which keeps `label` as its accessible name. */
  fit?: FitCard | undefined;
}
