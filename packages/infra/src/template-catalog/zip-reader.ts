import { crc32, inflateRawSync } from 'node:zlib';

import { AppError } from '@onart/contracts';

/** The most one entry may expand to; a template file is a few hundred KiB, so more is not a templates wheel. */
const MAX_ENTRY_BYTES = 64 * 1024 * 1024;

/** The most all the entries may expand to together; the templates wheel holds under 30 MiB. */
const MAX_TOTAL_BYTES = 512 * 1024 * 1024;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

/** A zip held in memory: the names it lists and the bytes of one file. */
export interface ZipFiles {
  /** Every file name (not the folders), as the archive spells it. */
  readonly names: readonly string[];
  /** The bytes of a file, or `undefined` when the archive has none by that name. @throws {AppError} `INTERNAL` when the entry is damaged. */
  read(name: string): Uint8Array | undefined;
}

interface Located {
  readonly method: number;
  readonly crc: number;
  readonly compressed: number;
  readonly size: number;
  readonly local: number;
}

const damaged = (what: string): AppError =>
  new AppError('INTERNAL', `The templates wheel is damaged: ${what}`, {
    details: { reason: 'format' },
  });

/** The offset of the end-of-central-directory record: the last 22+ bytes, scanned back over a trailing comment. */
function endOfDirectory(view: DataView): number {
  const last = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let at = view.byteLength - 22; at >= last; at -= 1) {
    if (view.getUint32(at, true) === EOCD) {
      return at;
    }
  }
  throw damaged('no end-of-archive record');
}

/** Reads the central directory: each file's name and where its bytes are. Zip64 archives are refused (a wheel of the templates is far below 4 GiB). */
function directoryOf(bytes: Uint8Array): Map<string, Located> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = endOfDirectory(view);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const found = new Map<string, Located>();
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > bytes.byteLength || view.getUint32(at, true) !== CENTRAL) {
      throw damaged('the file list is broken');
    }
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (!name.endsWith('/')) {
      found.set(name, {
        method: view.getUint16(at + 10, true),
        crc: view.getUint32(at + 16, true),
        compressed: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        local: view.getUint32(at + 42, true),
      });
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return found;
}

/** The raw (still compressed) bytes of a located file. */
function rawOf(bytes: Uint8Array, file: Located): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (file.local + 30 > bytes.byteLength || view.getUint32(file.local, true) !== LOCAL) {
    throw damaged('a file header is broken');
  }
  const start =
    file.local + 30 + view.getUint16(file.local + 26, true) + view.getUint16(file.local + 28, true);
  if (start + file.compressed > bytes.byteLength) {
    throw damaged('a file runs past the end');
  }
  return bytes.subarray(start, start + file.compressed);
}

/**
 * Opens a zip (a wheel) held in memory, with `node:zlib` alone: stored and deflated entries, each checked against its CRC-32 and size
 * and capped in size. Reads nothing until a file is asked for.
 * @throws {AppError} `INTERNAL` when the archive's directory is damaged.
 */
export function openZip(bytes: Uint8Array): ZipFiles {
  const directory = directoryOf(bytes);
  if ([...directory.values()].reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_BYTES) {
    throw damaged('it would unpack too large');
  }
  return {
    names: [...directory.keys()],
    read(name) {
      const file = directory.get(name);
      if (file === undefined) {
        return undefined;
      }
      if (file.size > MAX_ENTRY_BYTES) {
        throw damaged('a file is too large');
      }
      const raw = rawOf(bytes, file);
      let content: Uint8Array;
      if (file.method === STORED) {
        content = raw;
      } else if (file.method === DEFLATED) {
        try {
          content = inflateRawSync(raw, { maxOutputLength: Math.max(1, file.size) });
        } catch (error) {
          throw new AppError('INTERNAL', 'The templates wheel is damaged: a file does not unpack', {
            details: { reason: 'format' },
            cause: error,
          });
        }
      } else {
        throw damaged('a file is packed in a way this reader does not know');
      }
      if (content.byteLength !== file.size || crc32(content) !== file.crc) {
        throw damaged('a file does not match its checksum');
      }
      return content;
    },
  };
}
