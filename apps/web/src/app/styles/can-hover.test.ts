import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { TOUCH_QUERY } from '../../shared/lib/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '..', '..');

/** The feature and the value of a media query such as `(hover: none)`. */
const featureOf = (query: string): string[] =>
  /\(\s*([\w-]+)\s*:\s*([\w-]+)\s*\)/.exec(query)?.slice(1) ?? [];

/** What puts a rule under a pointer that can hover: the mixin, or the media query it writes. */
const COVER = /^(\+can-hover\b|@media\s*\(hover:\s*hover\))/;

/** A line of Sass with its place in the file. */
interface Line {
  readonly no: number;
  readonly text: string;
}

/** The Sass lines of a source: a `.sass` file whole, a `.vue` file's `<style>` blocks. */
function styleLines(path: string, source: string): Line[] {
  const lines = source.split('\n').map((text, i) => ({ no: i + 1, text }));
  if (path.endsWith('.sass')) {
    return lines;
  }
  const inside: Line[] = [];
  let open = false;
  for (const line of lines) {
    if (line.text.startsWith('</style>')) {
      open = false;
    } else if (open) {
      inside.push(line);
    } else if (line.text.startsWith('<style')) {
      open = true;
    }
  }
  return inside;
}

/** The lines that write `:hover` with no `+can-hover` (or hover media query) among the rules around them, as `no: text`. */
function hoverOutsideCanHover(lines: readonly Line[]): string[] {
  const parents: { indent: number; text: string }[] = [];
  const found: string[] = [];
  for (const { no, text } of lines) {
    const trimmed = text.trim();
    if (trimmed === '' || trimmed.startsWith('//')) {
      continue;
    }
    const indent = text.length - text.trimStart().length;
    while ((parents.at(-1)?.indent ?? -1) >= indent) {
      parents.pop();
    }
    if (/:hover\b/.test(trimmed) && !parents.some((parent) => COVER.test(parent.text))) {
      found.push(`${String(no)}: ${trimmed}`);
    }
    parents.push({ indent, text: trimmed });
  }
  return found;
}

/** Every Sass source of the SPA: its `.sass` files and the `.vue` components. */
function sources(): string[] {
  return readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(sass|vue)$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
}

describe('the one hover', () => {
  it('keeps every :hover of the sources inside +can-hover, so a tap on a phone leaves no hover behind', () => {
    // the scan trusts +can-hover to be the hover media query, the one the code's touch check (TOUCH_QUERY) denies
    const mixins = readFileSync(join(HERE, 'mixins.sass'), 'utf8');
    const media = /@mixin can-hover\r?\n\s+@media\s*(\([^)]*\))/.exec(mixins)?.[1] ?? '';
    expect([featureOf(media), featureOf(TOUCH_QUERY)]).toEqual([
      ['hover', 'hover'],
      ['hover', 'none'],
    ]);
    const outside = sources().flatMap((path) =>
      hoverOutsideCanHover(styleLines(path, readFileSync(path, 'utf8'))).map(
        (line) => `${relative(SRC, path).replaceAll('\\', '/')}:${line}`,
      ),
    );
    expect(outside).toEqual([]);
  });
});

describe('the finger layer', () => {
  it('follows the touch screen, not the width: a tablet under a finger gets it, a narrow window under a mouse does not', () => {
    const mixins = readFileSync(join(HERE, 'mixins.sass'), 'utf8');
    const touch = /@mixin touch\(.*\r?\n\s+@media\s*(\([^)]*\))/.exec(mixins)?.[1] ?? '';
    const layer = /@mixin touch-layer\(.*\r?\n((?:[ \t]+.*\r?\n|\r?\n)*)/.exec(mixins)?.[1] ?? '';
    const gates = layer
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^\+(touch|phone|tablet)\b/.test(line));
    expect([featureOf(touch), gates]).toEqual([featureOf(TOUCH_QUERY), ['+touch']]);
  });
});
