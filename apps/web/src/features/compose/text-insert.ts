/** A caret or selection inside a text. */
export interface Caret {
  start: number;
  end: number;
}

/** A text and where the caret goes. */
export interface Inserted {
  text: string;
  caret: number;
}

/**
 * Puts `snippet` into `value` at the caret (a saved prompt chip, click): into an empty field as it is,
 * else between the text before and after the selection, joined by commas the way a prompt is written
 * («cat, <snippet>, in the rain»); the selection is replaced, an existing comma is not doubled, and the
 * caret ends up right after the snippet.
 */
export function insertSnippet(value: string, snippet: string, caret: Caret): Inserted {
  if (value.trim() === '') {
    return { text: snippet, caret: snippet.length };
  }
  const before = value.slice(0, caret.start).replace(/\s+$/, '');
  const after = value.slice(caret.end).replace(/^[\s,]+/, '');
  const beforeSeparator = before === '' ? '' : /[,(]$/.test(before) ? ' ' : ', ';
  const afterSeparator = after === '' ? '' : ', ';
  const head = before + beforeSeparator + snippet;
  return { text: head + afterSeparator + after, caret: head.length };
}
