import { frameFileUrl } from '../../shared/lib/index.ts';

import type { PreviewWidth } from '../../shared/lib/index.ts';
import type { FrameId } from '@onart/contracts';

/** The previews the studio serves, smallest first; a tile takes the first that covers it, the largest (the studio never enlarges a picture) when none does. */
const LADDER: readonly PreviewWidth[] = [256, 768, 1600];

/**
 * The preview whose long side covers a tile of `width` × `height` CSS pixels on a screen with `ratio`
 * device pixels per CSS pixel: the smallest of 256, 768 and 1600 px that does, else 1600 px. A big tile on a sharp
 * screen needs more than 768 px, and a smaller preview stretched over it blurs.
 */
export function tilePreviewWidth(width: number, height: number, ratio: number): PreviewWidth {
  const need = Math.max(width, height) * Math.max(1, ratio);
  return LADDER.find((step) => step >= need) ?? 1600;
}

/** The URL of a frame's WebP preview for a tile (`/files/<id>?w=256|768|1600`). */
export function tilePreviewUrl(id: FrameId, width: number, height: number, ratio: number): string {
  return frameFileUrl(id, { w: tilePreviewWidth(width, height, ratio) });
}
