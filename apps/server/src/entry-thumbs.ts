import { AppError } from '@onart/contracts';
import { imagePath } from '@onart/core';

import type { HubClient, ThumbIndex } from '@onart/core';

// The thumbnails of the «Дифузія» entries: the 13 first entries ship theirs in `adapters/comfy-template`, so no
// network fetches them; an entry built from the templates index at run time has its picture on the index's CDN. Either
// way it is served like every card picture, by `GET /hub/images/<key>`. An entry's picture is registered in the shared picture index
// as the URL `entry:<id>`; the client the picture route fetches with answers that URL and every other URL from Hugging Face as before.
// No URL ever comes from a request.

/** The bytes of an entry's shipped thumbnail, or `undefined` when it has none (`templateThumb` of the template package). */
export type EntryThumb = (id: string) => Uint8Array | undefined;

/** The pictures of the entries that ship none: the templates index's own, fetched when the picture route asks. */
export interface RemoteThumbs {
  /** Whether the model has a template whose picture can be asked for. */
  has(id: string): boolean;
  /** The picture's bytes, or `undefined` when the template has none (the page then falls back to the author's picture, then the icon). */
  fetch(id: string, signal?: AbortSignal): Promise<Uint8Array | undefined>;
}

/** The URL a model's thumbnail is registered under in the picture index. */
const SCHEME = 'entry:';
const entryUrl = (id: string): string => `${SCHEME}${id}`;

/**
 * The path a model's thumbnail is served from (`/hub/images/<key>`), registering it in `thumbs`; `undefined` for a model with no
 * thumbnail, shipped or remote. Looks the shipped bytes up once per model.
 */
export const entryThumbPath = (
  thumb: EntryThumb,
  thumbs: ThumbIndex,
  remote?: RemoteThumbs,
): ((id: string) => string | undefined) => {
  const shipped = new Map<string, boolean>();
  return (id) => {
    let known = shipped.get(id);
    if (known === undefined) {
      known = thumb(id) !== undefined;
      shipped.set(id, known);
    }
    return known || remote?.has(id) === true ? imagePath(thumbs.register(entryUrl(id))) : undefined;
  };
};

/** The Hugging Face client with `entry:<id>` pictures answered from the shipped thumbnails, else the index's CDN (everything else passes through). */
export const withEntryThumbs = <C extends HubClient>(
  client: C,
  thumb: EntryThumb,
  remote?: RemoteThumbs,
): C => ({
  ...client,
  image: async (url: string, signal?: AbortSignal) => {
    if (!url.startsWith(SCHEME)) {
      return client.image(url, signal);
    }
    const id = url.slice(SCHEME.length);
    const bytes = thumb(id) ?? (await remote?.fetch(id, signal));
    if (bytes === undefined) {
      // a template the index has no picture for: the route answers 404 and the card shows the author's picture or the icon
      throw new AppError('NOT_FOUND', `No thumbnail is shipped for ${url}`);
    }
    return bytes;
  },
});
