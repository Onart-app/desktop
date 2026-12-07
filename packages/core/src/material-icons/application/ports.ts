import type { MaterialGlyph, MaterialIcon } from '@onart/contracts';

/**
 * Where Material Symbols come from (infra: Google's fixed hosts, never a URL from a request). A call that cannot reach Google rejects with
 * `CONFLICT` and `details.reason: 'offline'`; the caller's abort rejects with `CANCELLED`.
 */
export interface MaterialSource {
  /** Every icon of Material Symbols Rounded with its tags and categories. */
  list(): Promise<MaterialIcon[]>;
  /** The Rounded, weight 500 drawing of `name` on the 20-unit grid; `undefined` when Google has none by that name. */
  glyph(name: string): Promise<MaterialGlyph | undefined>;
}

/** The list as it was kept, and when it was fetched (milliseconds since the epoch). */
export interface KeptMaterialList {
  icons: MaterialIcon[];
  at: number;
}

/** The studio's kept copy of Material Symbols (infra: files under `<data>\cache\material`). */
export interface MaterialStore {
  /** The kept list; `undefined` when none was kept or the file cannot be read. */
  readList(): Promise<KeptMaterialList | undefined>;
  /** Keeps the list, replacing the one before. */
  writeList(list: KeptMaterialList): Promise<void>;
  /** The kept document of a glyph (`materialGlyphSvg`); `undefined` when none. Counts as a use. */
  readGlyph(name: string): Promise<string | undefined>;
  /** Keeps the document of a glyph, then trims the others: every glyph in `keep` stays, the rest are cut to the newest few. */
  writeGlyph(name: string, svg: string, keep: ReadonlySet<string>): Promise<void>;
}
