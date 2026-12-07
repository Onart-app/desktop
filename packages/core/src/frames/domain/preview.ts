/** The long sides, in pixels, a frame preview comes in. */
export const PREVIEW_SIZES = [256, 768, 1600] as const;

/** One of `PREVIEW_SIZES`. */
export type PreviewSize = (typeof PREVIEW_SIZES)[number];

/**
 * Reads the `w` query parameter of `GET /files/<id>`. Only the canonical decimal spelling of
 * a size counts (`256`, not `0256`, `256.0`, `+256` or ` 256`).
 * @param text - The raw parameter.
 * @returns The size, or `undefined` for anything else.
 */
export const parsePreviewSize = (text: string): PreviewSize | undefined =>
  PREVIEW_SIZES.find((size) => String(size) === text);

/**
 * The cache file name of a preview: the frame's bytes never change, so id + size is the whole key.
 * @param frameId - The frame's id.
 * @param size - The long side.
 */
export const previewFileName = (frameId: string, size: PreviewSize): string =>
  `${frameId}_${String(size)}.webp`;
