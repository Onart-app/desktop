import { w } from '../i18n/index.ts';
import {
  ImportRefusedSchema,
  MAX_IMPORT_BYTES,
  PICTURE_HEAD_BYTES,
  sniffPicture,
} from '@onart/contracts';

import { refusalData } from './refusals.ts';

import type { ImportRefusalReason } from '@onart/contracts';

/**
 * The `accept` list of every file dialog of the studio. Not `image/*`: a phone would offer HEIC, which the
 * server refuses; the explicit list makes iOS hand over a JPEG.
 */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/tiff,image/avif,image/gif';

/** The image types the studio keeps, by their extension for a file whose type the browser left empty. */
const SUPPORTED_BY_EXTENSION: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  avif: 'image/avif',
  gif: 'image/gif',
};
const SUPPORTED_TYPES: ReadonlySet<string> = new Set(Object.values(SUPPORTED_BY_EXTENSION));

/** Extensions the browser may leave without a type that are still pictures (to be refused by name as `format`). */
const OTHER_IMAGE_EXTENSION = /\.(bmp|heic|heif|svg|ico)$/i;

const extensionOf = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

/** The media type of `file`: the browser's, or, when it left it empty, the one its extension stands for. */
function typeOf(file: Pick<File, 'name' | 'type'>): string {
  return file.type === '' ? (SUPPORTED_BY_EXTENSION[extensionOf(file.name)] ?? '') : file.type;
}

/**
 * The picture files of a drop, a paste or a dialog (`FileList`, an array or nothing): the files whose type is
 * `image/*` — the ones the studio supports and the ones it will refuse by name (a GIF is a picture, so it
 * gets its «Формат не підтримується»). A text file or a folder is not ours and is dropped silently.
 */
export function imageFilesOf(list: FileList | readonly File[] | null | undefined): File[] {
  return [...(list ?? [])].filter(
    (file) =>
      file.type.startsWith('image/') ||
      (file.type === '' &&
        (extensionOf(file.name) in SUPPORTED_BY_EXTENSION ||
          OTHER_IMAGE_EXTENSION.test(file.name))),
  );
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/**
 * The name of a pasted picture, `paste-YYYYMMDD-HHmmss.<ext>` in local time (the browser names every pasted
 * picture `image.png`, which would make every paste a `_v2`). The extension follows the type.
 */
export function pastedName(type: string, now: Date): string {
  const subtype = type.startsWith('image/') ? type.slice('image/'.length) : '';
  const extension = subtype === 'jpeg' ? 'jpg' : /^[a-z0-9]{1,5}$/.test(subtype) ? subtype : 'png';
  const day = `${pad(now.getFullYear(), 4)}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `paste-${day}-${time}.${extension}`;
}

/** A pasted picture under the page's own name (`pastedName`, now): the browser calls every one `image.png`. */
export const pastedFile = (file: File): File =>
  new File([file], pastedName(file.type, new Date()), { type: file.type });

/** A file the studio will not even send, and why (the same words as the server's refusal). */
export interface PrefilterRefusal {
  name: string;
  reason: ImportRefusalReason;
}
/**
 * Sorts files into what the studio can take and what it will refuse without asking: a type other than PNG, JPEG, WebP,
 * TIFF, AVIF or GIF is `format`, a file over 200 MiB is `too-large` (the server would refuse both; the page spares the upload).
 */
export function prefilter(files: readonly File[]): { send: File[]; refused: PrefilterRefusal[] } {
  const send: File[] = [];
  const refused: PrefilterRefusal[] = [];
  for (const file of files) {
    if (!SUPPORTED_TYPES.has(typeOf(file))) {
      refused.push({ name: file.name, reason: 'format' });
    } else if (file.size > MAX_IMPORT_BYTES) {
      refused.push({ name: file.name, reason: 'too-large' });
    } else {
      send.push(file);
    }
  }
  return { send, refused };
}

/** Why a file did not make it: the server's refusal, or its call failed on the way (network, server). */
export type ImportMiss = ImportRefusalReason | 'failed';

/** The toast words of each miss, shared by the gallery's import and the references zone's upload. */
const MISS_TEXT: Readonly<Record<ImportMiss, string>> = {
  get format() {
    return w().web.shared.lib.imageFiles.miss.format;
  },
  get 'too-large'() {
    return w().web.shared.lib.imageFiles.miss['too-large'];
  },
  get unreadable() {
    return w().web.shared.lib.imageFiles.miss.unreadable;
  },
  get failed() {
    return w().common.couldNotLoad;
  },
};

/**
 * The reason an upload was refused, read from the error's typed `data` (`INVALID_INPUT` of `assets.upload`, or of a
 * body over the server's limit, which is `too-large`); null for any other failure.
 */
export function importRefusalReason(error: unknown): ImportRefusalReason | null {
  const data = refusalData(error);
  const parsed = ImportRefusedSchema.safeParse(data);
  return parsed.success ? parsed.data.reason : null;
}

/** A file that did not make it: its name and why. */
export interface MissedFile {
  name: string;
  reason: ImportMiss;
}

/**
 * The reason the server gave for a file, made finer where the file itself says more: a file of a picture type whose first bytes
 * are no picture at all (a renamed text, a cut or zeroed file) is a broken picture, `unreadable`, not a format the studio lacks.
 */
export async function refinedMiss(file: File, reason: ImportMiss): Promise<ImportMiss> {
  if (reason !== 'format' || !SUPPORTED_TYPES.has(typeOf(file))) {
    return reason;
  }
  const head = new Uint8Array(await file.slice(0, PICTURE_HEAD_BYTES).arrayBuffer());
  return sniffPicture(head) === undefined ? 'unreadable' : reason;
}

/** How many refused files a toast names one by one; more are counted. */
const NAMED_MISSES_MAX = 3;

/**
 * The words for files that did not make it: each file by its name with its own reason (`a.txt: Формат не підтримується`), one to a
 * line; past a few, how many (`4 файли відхилено`). Empty for none.
 */
export function missText(misses: readonly MissedFile[]): string {
  if (misses.length === 0) {
    return '';
  }
  const words = w().web.shared.lib.imageFiles;
  if (misses.length > NAMED_MISSES_MAX) {
    return words.rejected(misses.length);
  }
  return misses.map((miss) => words.missNamed(miss.name, MISS_TEXT[miss.reason])).join('\n');
}
