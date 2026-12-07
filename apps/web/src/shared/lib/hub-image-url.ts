import type { PreviewWidth } from './frame-url.ts';

/** What a hub picture URL can ask for: a WebP preview of this long side, or (bare) the original as fetched. */
interface HubImageOptions {
  w?: PreviewWidth;
}

/**
 * The URL of a hub picture on the studio the page came from, `frameFileUrl`'s twin: `path` is a `/hub/images/<key>` the
 * contract hands out (`HubRepo.thumb`, `HubDetail.images[].thumb`); bare it is the original as fetched, `{ w }` a WebP
 * preview of that long side (256 for a row and a tile, 768 for a tile on a sharp screen, 1600 for the phone's viewer).
 * The page never loads the pinned Hugging Face URL itself (the CSP allows `'self'` pictures only).
 */
export function hubImageUrl(path: string, options: HubImageOptions = {}): string {
  return options.w === undefined ? path : `${path}?w=${String(options.w)}`;
}

/**
 * The `srcset` of a card tile: the 256 and the 768 preview, so a normal screen loads the small one and a 2× screen the
 * larger. Pair it with `sizes` of the tile's box (`c-hub-thumb` does).
 */
export function hubImageSrcset(path: string): string {
  return `${hubImageUrl(path, { w: 256 })} 256w, ${hubImageUrl(path, { w: 768 })} 768w`;
}

/**
 * The URL of the Hugging Face picture of a repo's owner (`unsloth/Qwen3.5-4B-GGUF` → unsloth's): the studio's
 * `/hub/owners/<name>/picture`, sized like {@link hubImageUrl}. The studio answers 204 when the owner has none, so the
 * caller keeps its own icon behind it. `undefined` for a `repo` with no owner part.
 */
export function ownerPictureUrl(repo: string, options: HubImageOptions = {}): string | undefined {
  const owner = repo.split('/')[0];
  return owner === undefined || owner === '' || !repo.includes('/')
    ? undefined
    : hubImageUrl(`/hub/owners/${encodeURIComponent(owner)}/picture`, options);
}
