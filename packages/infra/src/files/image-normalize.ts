import { sniffPicture } from '@onart/contracts';

import { ImageRefusal, sniffFormat, withPicture } from './image-inspect.ts';

/** Whether the magic bytes at the start of a file (16 are enough) name a TIFF, an AVIF or a GIF: a picture `normalizeImage` makes PNG. */
export const needsConversion = (head: Uint8Array): boolean => {
  const claimed = sniffPicture(head);
  return claimed === 'gif' || claimed === 'tiff' || claimed === 'avif';
};

/**
 * Brings an imported picture to a format the studio stores: PNG, JPEG and WebP come back as they are; a TIFF, an AVIF or a still
 * GIF is decoded (its EXIF orientation applied) and written as a lossless PNG, so the gallery, the viewer, the references and the
 * engine read it like any other frame. Anything else is `format`; an animation or a multi-page file is `format` too; a picture past
 * sharp's pixel limit (the guard of the decode) is `too-large`; one that does not decode is `unreadable`.
 * @throws {ImageRefusal} with the reason.
 */
export const normalizeImage = async (bytes: Uint8Array): Promise<Uint8Array> => {
  if (sniffFormat(bytes) !== undefined) {
    return bytes;
  }
  const claimed = sniffPicture(bytes);
  if (claimed === undefined) {
    throw new ImageRefusal(
      'format',
      'The bytes are not a PNG, JPEG, WebP, TIFF, AVIF or GIF image',
    );
  }
  return withPicture(bytes, claimed, (image) => image.autoOrient().png().toBuffer());
};
