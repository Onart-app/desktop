import type { AssetFormat } from '@onart/contracts';

/** The stored file's extension per format: `jpg` for JPEG, as the files usually come. */
export const IMAGE_EXTENSION: Record<AssetFormat, string> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
};

/** Longest base name kept, in code points: room for `_v2` and the extension inside Windows' limits. */
const MAX_BASE_CODE_POINTS = 80;

/** Characters Windows forbids in a file name, and control characters. */
// eslint-disable-next-line no-control-regex -- control characters are exactly what is replaced
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;

/** Windows device names, which stay reserved with any extension: `con.png` and `aux.old.png` open the device. */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Spaces, dots and hyphens at the ends: Windows drops trailing dots and spaces, hyphens are noise. */
const EDGE = /^[\s.-]+|[\s.-]+$/g;

/** A last extension: a dot and a few letters or digits (a dot inside a title is not one). */
const EXTENSION = /\.[A-Za-z0-9]{1,8}$/;

/**
 * A file name an uploaded picture's name becomes: the sent name without its last extension, safe on
 * Windows. NFC-normalised; `<>:"/\|?*` and control characters become `-`; whitespace (tabs and line breaks too) becomes one space; spaces,
 * dots and `-` are trimmed at both ends; cut to 80 code points (never inside a surrogate pair); a Windows device
 * name gets `-img`; nothing left gives `upload`. Letters of any script stay. The caller adds the sniffed extension
 * and, on a clash, `_v2`.
 */
export const uploadBaseName = (fileName: string): string => {
  const cleaned = fileName
    .normalize('NFC')
    .replace(EXTENSION, '')
    .replaceAll(/\s+/g, ' ')
    .replaceAll(FORBIDDEN, '-')
    .replaceAll(EDGE, '');
  const cut = Array.from(cleaned).slice(0, MAX_BASE_CODE_POINTS).join('').replaceAll(EDGE, '');
  if (cut === '') {
    return 'upload';
  }
  const dot = cut.indexOf('.');
  const head = dot < 0 ? cut : cut.slice(0, dot);
  return DEVICE_NAME.test(head) ? `${head}-img${dot < 0 ? '' : cut.slice(dot)}` : cut;
};
