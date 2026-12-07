/**
 * Every text a person reads, one tree of objects per language (skill add-words). Ukrainian is the source and types the
 * others; English loads on demand from `@onart/i18n/en`. The package is a leaf: it imports at most the contracts' types and is
 * read by the SPA, the shell, the installer build and the pages the server serves (`apps/server/src/http/*-page.ts`), never by
 * core, infra or the rest of the server (they send codes).
 */
import type { uk } from './uk/index.ts';

/** The shape every language's tree has: the Ukrainian tree's. */
export type Tree = typeof uk;

export { makeFormat, UNIT } from './format.ts';
export type { Format } from './format.ts';
export { formatLocale, resolve } from './languages.ts';
export type { Language } from './languages.ts';
export { uk } from './uk/index.ts';
