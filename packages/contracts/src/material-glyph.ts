/**
 * The drawing of one Material Symbols icon as the studio serves it (`GET /looks/material/<name>.svg`): path data on the 20-unit grid of
 * the 20 px icon, the outline and, where it differs, the filled form (FILL 1). The server writes it, the SPA reads it: one format, one place.
 */
export interface MaterialGlyph {
  /** The outline (FILL 0). */
  outline: string;
  /** The filled form; absent when it is the same drawing. */
  fill?: string | undefined;
}

/** What path data on the grid is made of: commands, numbers, separators and minus signs. */
const PATH_DATA = '[MLHVCSQTAZ0-9 .,-]+';
const OUTLINE = new RegExp(`^<svg [^>]*><path d="(${PATH_DATA})"/>`);
const FILL = new RegExp(`<path class="fill" d="(${PATH_DATA})"/></svg>$`);

/** The SVG document of a glyph: a 20-unit viewBox with the outline and, when it differs, the filled form as `<path class="fill">`. */
export function materialGlyphSvg(glyph: MaterialGlyph): string {
  const fill = glyph.fill === undefined ? '' : `<path class="fill" d="${glyph.fill}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="${glyph.outline}"/>${fill}</svg>`;
}

/** The glyph a document of {@link materialGlyphSvg} holds; `undefined` for any other text (the SPA draws nothing from it). */
export function readMaterialGlyph(svg: string): MaterialGlyph | undefined {
  const outline = OUTLINE.exec(svg)?.[1];
  if (outline === undefined) {
    return undefined;
  }
  const fill = FILL.exec(svg)?.[1];
  return fill === undefined ? { outline } : { outline, fill };
}
