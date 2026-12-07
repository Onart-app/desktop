import type { AssetId, FrameId } from '@onart/contracts';

/** The preview widths `GET /files/<id>?w=` serves: tile, big tile, preview modal. */
export type PreviewWidth = 256 | 768 | 1600;

/** The formats `GET /files/<id>?format=` encodes: the stored PNG (with our metadata chunk), JPEG, WebP. */
export type ExportFormat = 'png' | 'jpeg' | 'webp';

/**
 * What a frame URL can ask for. A preview width and an export format never go together (the
 * server refuses it), so the type does not allow both.
 */
export type FrameFileOptions =
  { w?: PreviewWidth } | { format: ExportFormat; download?: boolean } | { download: true };

/**
 * The URL of a frame's image on the studio the page came from: `/files/<id>` is the stored PNG,
 * `{ w }` a WebP preview of that width, `{ format }` the frame encoded in that format, and
 * `download` makes the answer an attachment with the frame's own name.
 */
export function frameFileUrl(id: FrameId, options: FrameFileOptions = {}): string {
  const params = new URLSearchParams();
  if ('w' in options) {
    params.set('w', String(options.w));
  }
  if ('format' in options) {
    params.set('format', options.format);
  }
  if ('download' in options && options.download) {
    params.set('download', '1');
  }
  const query = params.toString();
  return query === '' ? `/files/${id}` : `/files/${id}?${query}`;
}

/**
 * The URL of an imported picture (an asset: a reference, or the mask a draft holds) on the studio the page came from: `GET /assets/<id>`,
 * the stored bytes, a 404 where the studio keeps none.
 */
export function assetFileUrl(id: AssetId): string {
  return `/assets/${id}`;
}
