import { AppError, MaterialIconNameSchema } from '@onart/contracts';
import { z } from 'zod';

import { readSlice } from '../hub/hf-body.ts';
import { fetchMaterialForm } from './material-grid.ts';

import type { MaterialGlyph, MaterialIcon } from '@onart/contracts';
import type { MaterialSource } from '@onart/core';

/** Google's icon metadata: the one URL the list comes from (a fixed host and path, never one from a request). */
export const MATERIAL_LIST_URL =
  'https://fonts.google.com/metadata/icons?key=material_symbols&incomplete=true';

/** How long the list (a few MB) and a glyph (under 1 KB) may take before Google counts as unreachable. */
const LIST_TIMEOUT_MS = 30_000;
const GLYPH_TIMEOUT_MS = 15_000;

/** The most bytes an answer of Google's is read to: the list is a few MB, a glyph's SVG a few KB; a longer body is a failure. */
const LIST_MOST_BYTES = 32 * 1024 * 1024;
const GLYPH_MOST_BYTES = 256 * 1024;

/** The family the studio draws; an icon that lists it as unsupported has no Rounded drawing. */
const FAMILY = 'Material Symbols Rounded';

/** The prefix Google puts before its JSON (it stops a page from running it as a script). */
const GUARD = ")]}'";

/** What the studio reads of an icon in Google's metadata; every other field is dropped. */
const UpstreamSchema = z.object({
  icons: z.array(
    z.object({
      name: z.string(),
      popularity: z.number().optional(),
      tags: z.array(z.string()).optional(),
      categories: z.array(z.string()).optional(),
      unsupported_families: z.array(z.string()).optional(),
    }),
  ),
});

/** What {@link makeMaterialSource} can be tuned with. */
export interface MaterialSourceOptions {
  /** The `fetch` to use; a test hands one that answers as Google does. */
  fetch?: typeof fetch;
}

/** `fetcher` whose successful answers are read to at most `most` bytes (the rest cancelled); a longer body throws. */
const bounded =
  (fetcher: typeof fetch, most: number): typeof fetch =>
  async (input, init) => {
    const response = await fetcher(input, init);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return new Response(null, { status: response.status });
    }
    const { bytes, exceeded } = await readSlice(response, 0, most);
    if (exceeded) {
      throw new Error(`The answer is longer than ${String(most)} bytes`);
    }
    return new Response(bytes, { status: response.status, headers: response.headers });
  };

/** The failure of a call that could not be answered: Google is out of reach, or answered what the studio cannot read. */
const unreachable = (message: string, reason: 'offline' | 'format', cause: unknown): AppError =>
  new AppError('CONFLICT', message, { details: { reason }, cause });

/** The icons of Google's metadata that have a Rounded drawing and a name the studio accepts, the most popular first. */
function materialIconsOf(text: string): MaterialIcon[] {
  const body = text.startsWith(GUARD) ? text.slice(GUARD.length) : text;
  const parsed = UpstreamSchema.parse(JSON.parse(body));
  return parsed.icons
    .filter(
      (icon) =>
        MaterialIconNameSchema.safeParse(icon.name).success &&
        icon.unsupported_families?.includes(FAMILY) !== true,
    )
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0) || a.name.localeCompare(b.name))
    .map((icon) => ({
      name: icon.name,
      tags: [...new Set(icon.tags ?? [])],
      categories: icon.categories ?? [],
    }));
}

/**
 * core's `MaterialSource` over Google: the list from its icon metadata and a glyph from its static SVGs, both on fixed URLs
 * (`MATERIAL_LIST_URL`, `fonts.gstatic.com`); only a name that is a Material name ever reaches a URL, and a redirect is a failure, so no
 * other host is ever asked. A wire failure, a timeout or an HTTP error is `CONFLICT` with `details.reason: 'offline'`; an answer
 * the studio cannot read is `CONFLICT` with `reason: 'format'`.
 */
export function makeMaterialSource(options: MaterialSourceOptions = {}): MaterialSource {
  const listFetch = bounded(options.fetch ?? fetch, LIST_MOST_BYTES);
  const glyphFetch = bounded(options.fetch ?? fetch, GLYPH_MOST_BYTES);
  return {
    list: async () => {
      let text: string;
      try {
        const response = await listFetch(MATERIAL_LIST_URL, {
          redirect: 'error',
          signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${String(response.status)}`);
        }
        text = await response.text();
      } catch (error) {
        throw unreachable('Google’s icon list cannot be reached', 'offline', error);
      }
      try {
        return materialIconsOf(text);
      } catch (error) {
        throw unreachable('Google’s icon list cannot be read', 'format', error);
      }
    },
    glyph: async (name): Promise<MaterialGlyph | undefined> => {
      if (!MaterialIconNameSchema.safeParse(name).success) {
        throw new AppError('INVALID_INPUT', `${name} is not the name of a Material icon`);
      }
      const init = { redirect: 'error', signal: AbortSignal.timeout(GLYPH_TIMEOUT_MS) } as const;
      try {
        const outline = await fetchMaterialForm(glyphFetch, name, 'wght500', init);
        if (outline === undefined) {
          return undefined;
        }
        const fill = await fetchMaterialForm(glyphFetch, name, 'wght500fill1', init);
        return fill === undefined || fill === outline ? { outline } : { outline, fill };
      } catch (error) {
        throw unreachable(`The drawing of ${name} cannot be fetched`, 'offline', error);
      }
    },
  };
}
