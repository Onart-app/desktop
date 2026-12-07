// The shipped entries: the data file `seed/catalog.json`, the last built catalog (rewritten by `scripts/write-seed.ts`; the importer's
// `import <id>` puts one entry into it). A static JSON import, so the bundle needs no file access.
import seed from '../seed/catalog.json' with { type: 'json' };

/** One entry of the seed as stored: the raw entry (the package parses it) and its shipped thumbnail, when the index had a picture. */
export interface EntryFile {
  readonly entry: unknown;
  readonly thumb?: { readonly mime: string; readonly base64: string };
}

/** Every entry of the seed, in id order. */
export const ENTRY_FILES: readonly EntryFile[] = seed.entries;
