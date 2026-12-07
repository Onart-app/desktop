import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compileString } from 'sass';

/** An sRGB colour as its three channels, 0 to 255. */
export type Rgb = readonly [number, number, number];

/** A colour as the stylesheet compiler prints it: its channels and its alpha. */
export interface Colour {
  readonly rgb: Rgb;
  readonly alpha: number;
}

/** One colour as the compiler prints it: `#rrggbb`, `rgb(r, g, b)` or `rgba(r, g, b, a)`. */
export function parseColour(text: string): Colour {
  const numbers = text.startsWith('#')
    ? (text.slice(1).match(/../g) ?? []).map((pair) => parseInt(pair, 16))
    : (/\(([^)]*)\)/.exec(text)?.[1] ?? '').split(',').map((part) => Number(part.trim()));
  const [r, g, b, alpha = 1] = numbers;
  if (r === undefined || g === undefined || b === undefined || numbers.some(Number.isNaN)) {
    throw new Error(`not a plain colour: ${text}`);
  }
  return { rgb: [r, g, b], alpha };
}

/**
 * Compiles a probe that `@use`s `functions.sass` or `mixins.sass`, so a test reads the real ones; returns the CSS. `indented` reads
 * the source as a component's `<style lang="sass">` block.
 */
export function compile(source: string, syntax: 'scss' | 'indented' = 'scss'): string {
  return compileString(source, {
    syntax,
    loadPaths: [dirname(fileURLToPath(import.meta.url))],
  }).css;
}

/** WCAG relative luminance of an sRGB colour. */
function luminance([r, g, b]: Rgb): number {
  const [lr, lg, lb] = [r, g, b].map((channel) => {
    const c = channel / 255;
    return c <= 0.039_28 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (lr ?? 0) + 0.7152 * (lg ?? 0) + 0.0722 * (lb ?? 0);
}

/** WCAG contrast ratio of two colours. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** The OKLab position, and the OKLCH lightness (0 to 1), chroma and hue (degrees), of an sRGB colour. */
export function oklch([r, g, b]: Rgb): { l: number; a: number; b: number; c: number; h: number } {
  const [lr = 0, lg = 0, lb = 0] = [r, g, b].map((channel) => {
    const c = channel / 255;
    return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.412_221_470_8 * lr + 0.536_332_536_3 * lg + 0.051_445_992_9 * lb);
  const m = Math.cbrt(0.211_903_498_2 * lr + 0.680_699_545_1 * lg + 0.107_396_956_6 * lb);
  const s = Math.cbrt(0.088_302_461_9 * lr + 0.281_718_837_6 * lg + 0.629_978_700_5 * lb);
  const lightness = 0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s;
  const a = 1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s;
  const bb = 0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s;
  return {
    l: lightness,
    a,
    b: bb,
    c: Math.hypot(a, bb),
    h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360,
  };
}

/** The OKLCH lightness of a colour in %, the unit of the base table. */
export function lightness(rgb: Rgb): number {
  return oklch(rgb).l * 100;
}
