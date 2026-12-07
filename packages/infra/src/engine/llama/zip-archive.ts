import { crc32, createInflateRaw } from 'node:zlib';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { supplyError } from '../install/archive.ts';
import { isInside } from '../install/helpers.ts';
import { entryProblem } from '../install/tar-entries.ts';

import type { TarKind } from '../install/tar-entries.ts';

/** One entry of a zip, as its central directory states it. */
interface ZipEntry {
  /** The entry's path with forward slashes, as written. */
  readonly path: string;
  readonly kind: TarKind;
  /** The uncompressed size the directory states. */
  readonly size: number;
  readonly compressedSize: number;
  /** 0 stored, 8 deflated; anything else is refused when it is unpacked. */
  readonly method: number;
  /** CRC-32 of the uncompressed bytes. */
  readonly crc: number;
  /** Where the entry's local header starts. */
  readonly offset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const EOCD_SIZE = 22;
const EOCD_SEARCH = EOCD_SIZE + 0xffff;
const CENTRAL_SIGNATURE = 0x02014b50;
const CENTRAL_SIZE = 46;
const LOCAL_SIGNATURE = 0x04034b50;
const LOCAL_SIZE = 30;
const STORED = 0;
const DEFLATED = 8;
/** The central directory's 16-bit and 32-bit "look in the zip64 record" markers. */
const ZIP64_COUNT = 0xffff;
const ZIP64_FIELD = 0xffffffff;
const ENCRYPTED = 0x1;
/** `S_IFMT` and `S_IFLNK` of a Unix mode in the upper half of the external attributes. */
const UNIX_TYPE_MASK = 0o170000;
const UNIX_SYMLINK = 0o120000;
/** `FILE_ATTRIBUTE_REPARSE_POINT`: a Windows link. */
const REPARSE_POINT = 0x400;
const MADE_ON_UNIX = 3;

const unpackError = (zip: string, problem: string) =>
  supplyError('unpack', `${zip} is refused: ${problem}`, { file: problem });

/** The kind of an entry from its name and attributes: a folder, a plain file, or a link (never unpacked). */
const kindOf = (name: string, madeBy: number, attributes: number, flags: number): TarKind => {
  const unixType = madeBy >> 8 === MADE_ON_UNIX ? (attributes >>> 16) & UNIX_TYPE_MASK : 0;
  if (
    unixType === UNIX_SYMLINK ||
    (attributes & REPARSE_POINT) !== 0 ||
    (flags & ENCRYPTED) !== 0
  ) {
    return 'other';
  }
  return name.endsWith('/') ? 'dir' : 'file';
};

/**
 * The entries of the zip at `file`, read from its central directory with no unpacking. A zip64 archive, a split one or one
 * whose directory is cut is refused (the release zips are none of these).
 * @throws AppError `ENGINE_SUPPLY` (`unpack`)
 */
const readZipEntries = async (file: string): Promise<ZipEntry[]> => {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const tailLength = Math.min(size, EOCD_SEARCH);
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, size - tailLength);
    let at = tail.length - EOCD_SIZE;
    while (at >= 0 && tail.readUInt32LE(at) !== EOCD_SIGNATURE) at -= 1;
    if (at < 0) throw unpackError(file, 'it is not a zip');
    const count = tail.readUInt16LE(at + 10);
    const length = tail.readUInt32LE(at + 12);
    const offset = tail.readUInt32LE(at + 16);
    if (count === ZIP64_COUNT || length === ZIP64_FIELD || offset === ZIP64_FIELD) {
      throw unpackError(file, 'a zip64 archive');
    }
    if (offset + length > size) throw unpackError(file, 'its directory is cut off');
    const directory = Buffer.alloc(length);
    await handle.read(directory, 0, length, offset);
    return entriesOf(file, directory, count);
  } finally {
    await handle.close();
  }
};

/** Reads `count` entries from the central directory's bytes. */
const entriesOf = (file: string, directory: Buffer, count: number): ZipEntry[] => {
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let index = 0; index < count; index += 1) {
    if (at + CENTRAL_SIZE > directory.length || directory.readUInt32LE(at) !== CENTRAL_SIGNATURE) {
      throw unpackError(file, 'its directory is damaged');
    }
    const flags = directory.readUInt16LE(at + 8);
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    const name = directory.toString('utf8', at + CENTRAL_SIZE, at + CENTRAL_SIZE + nameLength);
    entries.push({
      path: name,
      kind: kindOf(name, directory.readUInt16LE(at + 4), directory.readUInt32LE(at + 38), flags),
      method: directory.readUInt16LE(at + 10),
      crc: directory.readUInt32LE(at + 16),
      compressedSize: directory.readUInt32LE(at + 20),
      size: directory.readUInt32LE(at + 24),
      offset: directory.readUInt32LE(at + 42),
    });
    at += CENTRAL_SIZE + nameLength + extraLength + commentLength;
  }
  return entries;
};

/** Passes bytes on, counting them and their CRC-32, and ends the stream with an error when they exceed or miss the entry's facts. */
const checking = (entry: ZipEntry, zip: string): Transform => {
  let received = 0;
  let crc = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      if (received > entry.size) {
        done(unpackError(zip, `${entry.path} is larger than it says`));
        return;
      }
      crc = crc32(chunk, crc);
      done(null, chunk);
    },
    flush(done) {
      done(
        received === entry.size && crc === entry.crc
          ? null
          : unpackError(zip, `${entry.path} does not match its checksum`),
      );
    },
  });
};

/** Where the entry's data starts: after its local header, whose name and extra lengths may differ from the directory's. */
const dataStart = async (zip: string, entry: ZipEntry): Promise<number> => {
  const handle = await open(zip, 'r');
  try {
    const header = Buffer.alloc(LOCAL_SIZE);
    await handle.read(header, 0, LOCAL_SIZE, entry.offset);
    if (header.readUInt32LE(0) !== LOCAL_SIGNATURE)
      throw unpackError(zip, 'a local header is damaged');
    return entry.offset + LOCAL_SIZE + header.readUInt16LE(26) + header.readUInt16LE(28);
  } finally {
    await handle.close();
  }
};

/** The entry's bytes, inflated when it is deflated. */
const bytesOf = async (zip: string, entry: ZipEntry): Promise<Readable> => {
  if (entry.compressedSize === 0) return Readable.from([]);
  const start = await dataStart(zip, entry);
  const raw = createReadStream(zip, { start, end: start + entry.compressedSize - 1 });
  return entry.method === DEFLATED ? raw.pipe(createInflateRaw()) : raw;
};

/**
 * Unpacks the zip's files into `into` (made when absent): every entry is judged first (no link, no path that leaves the folder, no
 * second entry of a name already taken in `taken`), then each file is written to its place and checked by size and CRC-32 as it goes.
 * A zip with a compression other than stored or deflated is refused. `taken` carries the names (lower case) of earlier zips of the
 * same folder, so two zips that name one file are refused rather than one winning.
 * @throws AppError `ENGINE_SUPPLY` (`unpack`), `CANCELLED` is the caller's: an aborted `signal` rejects with its reason
 */
export const unpackZip = async (
  zip: string,
  into: string,
  taken: Set<string>,
  options: { readonly signal?: AbortSignal | undefined } = {},
): Promise<number> => {
  const entries = await readZipEntries(zip);
  const root = resolve(into);
  for (const entry of entries) {
    const problem = entryProblem(entry);
    if (problem !== undefined) throw unpackError(zip, problem);
    if (entry.kind === 'file') {
      if (entry.method !== STORED && entry.method !== DEFLATED) {
        throw unpackError(zip, `${entry.path} is compressed in a way this studio does not read`);
      }
      if (!isInside(resolve(root, entry.path), root))
        throw unpackError(zip, `${entry.path} leaves its folder`);
      const key = entry.path.toLowerCase();
      if (taken.has(key)) throw unpackError(zip, `${entry.path} is named twice`);
      taken.add(key);
    }
  }
  await mkdir(root, { recursive: true });
  let written = 0;
  for (const entry of entries.filter((one) => one.kind === 'file')) {
    const target = join(root, entry.path);
    await mkdir(dirname(target), { recursive: true });
    await pipeline(
      await bytesOf(zip, entry),
      checking(entry, zip),
      createWriteStream(target, { flags: 'wx' }),
      options.signal === undefined ? {} : { signal: options.signal },
    );
    written += 1;
  }
  return written;
};
