import { assetFileUrl } from '../../shared/lib/index.ts';

import type { AssetId } from '@onart/contracts';

/** The key of the circle that stands for a base's painted area in a `c-ref-circles` row (the panel's and the viewer's): it is no reference and no frame. */
export const MASK_CIRCLE = 'mask';

/** How many painted areas the page keeps as object URLs: the one in the panel and a few before it (the draft holds one); they paint the circles with no request. */
const REMEMBERED = 4;

/** The areas this page painted, by the asset each became: an object URL of the mask file, oldest first. */
const made = new Map<AssetId, string>();

/**
 * Keeps the mask file `png` that became asset `id`, so the circles can show it with no request. The
 * newest `REMEMBERED` are kept; an older one's object URL is revoked.
 */
export function rememberMask(id: AssetId, png: Blob): void {
  const old = made.get(id);
  if (old !== undefined) {
    URL.revokeObjectURL(old);
    made.delete(id);
  }
  made.set(id, URL.createObjectURL(png));
  for (const [oldest, url] of made) {
    if (made.size <= REMEMBERED) {
      break;
    }
    URL.revokeObjectURL(url);
    made.delete(oldest);
  }
}

/** The URL of the mask file of asset `id` that this page painted, or undefined (a draft kept through a reload: `maskFileUrl`). */
export function madeMaskUrl(id: AssetId): string | undefined {
  return made.get(id);
}

/**
 * Where the layer of the area mode reads the mask of asset `id` from: the file this page painted, else the studio's own copy
 * (`GET /assets/<id>`), which is how a mask from a reloaded draft comes back as the layer's first layer. A copy the studio no
 * longer holds loads nothing, and the layer starts empty.
 */
export function maskFileUrl(id: AssetId): string {
  return made.get(id) ?? assetFileUrl(id);
}
