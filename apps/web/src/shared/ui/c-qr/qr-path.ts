import { encode } from 'uqr';

/** The side of one module on screen, in px: 4 keeps a 25-module code (a 27-character address) at about 130 px. */
export const QR_MODULE_PX = 4;

/** The empty border around the code, in modules (the QR standard asks for four). */
export const QR_QUIET_ZONE = 4;

/** A QR code ready to draw: one SVG path of its dark modules and its size. */
export interface QrDrawing {
  /** Modules along one side, without the quiet zone. */
  modules: number;
  /** The viewBox side, in modules: the code and the quiet zone on both sides. */
  box: number;
  /** The drawn side in px (`box` × {@link QR_MODULE_PX}). */
  px: number;
  /** How many modules are dark. */
  dark: number;
  /** The dark modules as SVG path data, a horizontal run per `M x y h n v1 h-n z` (module units, quiet zone included). */
  path: string;
}

/** A URL that is only scheme, IP address and port. */
const BARE_ADDRESS = /^https?:\/\/[\d.]+:\d+\/?$/i;

/**
 * The text the code carries: a bare `http://ip:port` address goes in upper case, which fits QR's alphanumeric mode (a
 * smaller code with larger modules at the same size). The scheme and an IP are not case-sensitive, so it opens the same.
 */
export function qrText(text: string): string {
  return BARE_ADDRESS.test(text) ? text.toUpperCase() : text;
}

/**
 * Encodes `text` (error correction M, the smallest version that holds it) and turns the matrix into one path: each
 * run of dark modules in a row is one rectangle, so a 25 × 25 code is a few hundred characters of path data.
 */
export function drawQr(text: string): QrDrawing {
  const { data } = encode(qrText(text), { ecc: 'M', border: 0 });
  const modules = data.length;
  const parts: string[] = [];
  let dark = 0;
  data.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== true) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < row.length && row[x] === true) {
        x += 1;
      }
      dark += x - start;
      parts.push(
        `M${String(start + QR_QUIET_ZONE)} ${String(y + QR_QUIET_ZONE)}h${String(x - start)}v1h-${String(x - start)}z`,
      );
    }
  });
  const box = modules + QR_QUIET_ZONE * 2;
  return { modules, box, px: box * QR_MODULE_PX, dark, path: parts.join('') };
}
