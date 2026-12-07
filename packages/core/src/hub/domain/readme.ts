import { HUB_README_MAX, providerOfRepo } from '@onart/contracts';
import { Marked } from 'marked';

import { htmlBlocks } from './doc-html.ts';
import { capDoc, textDoc } from './doc-text.ts';
import { repoUrl } from './marks.ts';

import type { DocBase } from './doc-text.ts';
import type { Doc } from '@onart/contracts';

/** `---` front matter at the very start of the file. */
const FRONT_MATTER = /^\uFEFF?---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/;

/** The keys a Hugging Face model card's metadata starts with. */
const CARD_KEYS =
  'license|base_model|tags|library_name|pipeline_tag|language|datasets|widget|instance_prompt|inference|model-index|metrics|thumbnail';

/**
 * A card's metadata pasted further down (some cards repeat their front matter under a heading): a `---`
 * line whose next line starts with a card key, up to the next `---` line or the end. A plain rule (`---`) followed by
 * prose, or by keys of its own, stays.
 */
const LATE_CARD = new RegExp(
  `(^|\\n)---[ \\t]*\\n(?:${CARD_KEYS}):[\\s\\S]*?(?:\\n(?:---|\\.\\.\\.)[ \\t]*(?=\\n|$)|$)`,
  'g',
);

/**
 * The most characters of a Markdown README's source that are read: three times what a card keeps ({@link HUB_README_MAX}), which leaves
 * room for the markup. The parse runs on the event loop and a hostile card (a long run of `[` and `*`) can make it slow in the length of
 * its source, so what lies past the cap is never read.
 */
export const README_PARSE_MAX = 3 * HUB_README_MAX;

/** GitHub-flavoured Markdown; raw HTML passes through untouched (the HTML reader is what makes it safe). */
const markdown = new Marked({ gfm: true, async: false });

/** The Markdown without the card's metadata (front matter, or the same pasted further down). */
function cardBody(source: string): string {
  return source.replaceAll('\r\n', '\n').replace(FRONT_MATTER, '').replaceAll(LATE_CARD, '$1');
}

/**
 * Where the relative links and pictures of a Hugging Face repo's README at `revision` lead: its page for a link, the
 * file itself for a picture. A Civitai description has no files of its own: its relative addresses lead to the site.
 */
export function repoDocBase(repo: string, revision: string): DocBase {
  if (providerOfRepo(repo) === 'civitai') {
    return { link: 'https://civitai.com/', image: 'https://civitai.com/' };
  }
  const root = `${repoUrl(repo)}/`;
  return { link: `${root}blob/${revision}/`, image: `${root}resolve/${revision}/` };
}

/**
 * A Markdown README (Hugging Face's and GitHub's: GitHub tables and raw HTML in it) as a document: the card's
 * metadata cut (front matter, or the same pasted further down), tables, lists, headings, code and quotes as blocks, relative
 * links and pictures made absolute against `base`, and nothing that runs: no script, style, frame, event handler or
 * non-https address survives. Only the first {@link README_PARSE_MAX} characters of `source` are read; at most {@link HUB_README_MAX}
 * characters of text come out.
 */
export function markdownDoc(source: string, base?: DocBase): Doc {
  const body = cardBody(source.slice(0, README_PARSE_MAX));
  try {
    return capDoc(htmlBlocks(markdown.parse(body, { async: false }), base), HUB_README_MAX);
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }
    // A page nested past what the parsers can hold is read as plain text, so the card still has its words.
    return capDoc(textDoc(body), HUB_README_MAX);
  }
}

/** An HTML description (Civitai's) as a document, read like the HTML inside a README; at most {@link HUB_README_MAX} characters. */
export function htmlDoc(html: string, base?: DocBase): Doc {
  return capDoc(htmlBlocks(html, base), HUB_README_MAX);
}

/** A plain-text description (a template's own text) as a document of paragraphs; at most {@link HUB_README_MAX} characters. */
export function plainDoc(text: string): Doc {
  return capDoc(textDoc(text), HUB_README_MAX);
}
