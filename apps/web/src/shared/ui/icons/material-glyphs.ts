import { MATERIAL_ICON_PREFIX, readMaterialGlyph } from '@onart/contracts';
import { shallowReactive } from 'vue';

import { maskPaths } from './icon-paths.ts';

import type { MaterialGlyph } from '@onart/contracts';
import type { MaskPath } from './icon-paths.ts';
import type { MaterialIconName } from './registry.ts';

/**
 * The Material Symbols drawn so far, name → drawing; `null` is a name the studio has no drawing for (it draws the empty square for good). The
 * studio keeps the drawings (its cache is their one owner); this is the page's memory only, bounded by the set itself (about 3900 glyphs, a few MB at most), gone with the page.
 */
const drawings = shallowReactive(new Map<string, MaterialGlyph | null>());

/** The names asked for and not given up: a name is fetched once, and again only after a failure. */
const asked = new Set<string>();

/** The studio's path of a glyph (`GET /looks/material/<name>.svg`); the page never loads Google's URL itself (the CSP allows its own origin only). */
const glyphUrl = (name: string): string => `/looks/material/${name}.svg`;

/** Fetches a glyph's document; a failed ask (offline studio, a busy one) is forgotten so the next draw asks again. */
async function fetchGlyph(name: string): Promise<void> {
  try {
    const response = await fetch(glyphUrl(name));
    if (response.ok) {
      drawings.set(name, readMaterialGlyph(await response.text()) ?? null);
    } else if (response.status === 404) {
      drawings.set(name, null);
    } else {
      asked.delete(name);
    }
  } catch {
    // the studio could not be reached: nothing is drawn, and the next draw of this icon asks again
    asked.delete(name);
  }
}

/**
 * The drawing of Material icon `name` (no prefix, no `-filled`): `undefined` while it is on its way (the first ask starts the fetch; reading it in a
 * computed or a render makes that re-run when it arrives), `null` when the studio has none.
 */
function materialGlyphOf(name: string): MaterialGlyph | null | undefined {
  const known = drawings.get(name);
  if (known === undefined && !asked.has(name)) {
    asked.add(name);
    void fetchGlyph(name);
  }
  return known;
}

/** The suffix a Material icon's pressed form wears. */
const FILLED = '-filled';

/**
 * The mask paths of a Material icon by its icon name (`material:flight`, or `material:flight-filled` for the pressed form): the glyph as
 * the registry's glyphs are drawn, one filled path; none while the drawing is on its way or the studio has none, so the icon keeps
 * its square.
 */
export function materialMaskPaths(icon: MaterialIconName): readonly MaskPath[] {
  const named = icon.slice(MATERIAL_ICON_PREFIX.length);
  const filled = named.endsWith(FILLED);
  const glyph = materialGlyphOf(filled ? named.slice(0, -FILLED.length) : named);
  if (glyph === undefined || glyph === null) {
    return [];
  }
  const d = filled && glyph.fill !== undefined ? glyph.fill : glyph.outline;
  return maskPaths([['path', { d, fill: 'currentColor', stroke: 'none' }]]);
}
