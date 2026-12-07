import { w } from '../../shared/i18n/index.ts';

import type { Author } from '@onart/contracts';

/** How a request names who made it. */
export interface AuthorLabel {
  name: string;
  /** An agent works through the CLI, which the UI marks with the terminal icon. */
  agent: boolean;
  /** The tooltip of the name: who exactly is behind it («Агент CLI», with the author's slug when it is not the CLI's default `cli`). Empty for the user. */
  hint: string;
}

/**
 * The studio's own user is never named: `user` has an empty `name`, and a line that draws it leaves the name and its divider out.
 * Every `agent:*` author is «Агент» with the terminal mark, whatever its slug (any program may drive the CLI, not only one
 * agent): the slug only goes into `hint`, the tooltip — «Агент CLI» for the CLI's default `agent:cli`, «Агент CLI (claude)»
 * for a named one — so one agent never shows under several names.
 */
export function authorLabel(author: Author): AuthorLabel {
  if (author === 'user') {
    return { name: '', agent: false, hint: '' };
  }
  const slug = author.slice('agent:'.length);
  const name = w().web.entities.frame.agent;
  return {
    name,
    agent: true,
    hint: slug === 'cli' ? `${name} CLI` : `${name} CLI (${slug})`,
  };
}

/** The average width of one character of the prompt's type, in px (14 px Inter), for estimating its lines. */
const CHAR_WIDTH = 7.5;
/** The most lines a group head shows of its prompt. */
const HEAD_MAX_LINES = 2;

/**
 * How many lines a prompt needs in a head `width` px wide, 1 to 2. An estimate that leans towards two
 * (a head is drawn at a fixed height so the gallery can skip what is off screen): too many lines only
 * leaves a little space, too few would cut text.
 */
export function promptLines(prompt: string, width: number): number {
  const perLine = Math.max(1, Math.floor(width / CHAR_WIDTH));
  return prompt.length * 1.05 > perLine ? HEAD_MAX_LINES : 1;
}
