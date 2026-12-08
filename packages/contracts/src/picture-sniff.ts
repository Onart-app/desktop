/** A format of a picture the studio reads: the stored ones (PNG, JPEG, WebP), and those an import converts to PNG. */
export type PictureFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'tiff' | 'avif';

/** How many bytes from the start of a file `sniffPicture` needs. */
export const PICTURE_HEAD_BYTES = 12;

const ascii = (text: string): number[] => Array.from(text, (char) => char.charCodeAt(0));

/** The magic bytes of each format: pieces `[offset, bytes]` that must all match (AVIF: an `ftyp` box of brand `avif` or `avis`). */
const SIGNATURES: readonly (readonly [PictureFormat, readonly (readonly [number, number[]])[]])[] =
  [
    ['png', [[0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]]],
    ['jpeg', [[0, [0xff, 0xd8, 0xff]]]],
    [
      'webp',
      [
        [0, ascii('RIFF')],
        [8, ascii('WEBP')],
      ],
    ],
    ['gif', [[0, ascii('GIF8')]]],
    ['tiff', [[0, [0x49, 0x49, 0x2a, 0x00]]]],
    ['tiff', [[0, [0x4d, 0x4d, 0x00, 0x2a]]]],
    [
      'avif',
      [
        [4, ascii('ftyp')],
        [8, ascii('avif')],
      ],
    ],
    [
      'avif',
      [
        [4, ascii('ftyp')],
        [8, ascii('avis')],
      ],
    ],
  ];

/** The format the magic bytes claim among all the studio reads, or undefined for anything else. */
export const sniffPicture = (bytes: Uint8Array): PictureFormat | undefined =>
  SIGNATURES.find(([, pieces]) =>
    pieces.every(([at, magic]) => magic.every((byte, i) => bytes[at + i] === byte)),
  )?.[0];
