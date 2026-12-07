import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { crc32 } from 'node:zlib';

import { AppError } from '@onart/contracts';

import type { FileHandle } from 'node:fs/promises';

/*
 * The zip of the transfer files: every entry stored as it is (pictures do not shrink) and every size and offset in its zip64
 * field, so a gallery past 4 GiB and past 65 535 files is one plain archive any unzip opens. The reader reads exactly this layout.
 */

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const END = 0x06054b50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END64_SIZE = 56;
const LOCATOR64_SIZE = 20;
const END_SIZE = 22;
/** Zip 4.5: the version that knows zip64. */
const VERSION = 45;
/** The names are UTF-8. */
const UTF8_NAMES = 0x0800;
const ZIP64_TAG = 0x0001;
const FULL32 = 0xffffffff;
const FULL16 = 0xffff;
/** The local zip64 field: tag, size, two sizes. */
const LOCAL_EXTRA = 20;
/** The central zip64 field: tag, size, two sizes and the offset. */
const CENTRAL_EXTRA = 28;
/** The most a JSON entry the reader takes into memory may weigh. */
const MAX_JSON_ENTRY_BYTES = 512 * 1024 * 1024;

/** A file that is not a transfer file of ours: `INVALID_INPUT` with `reason: 'format'`. */
export const notOurs = (file: string, what: string): AppError =>
  new AppError('INVALID_INPUT', `${file} is not an Onart transfer file: ${what}`, {
    details: { reason: 'format' },
  });

interface Written {
  readonly name: Buffer;
  readonly crc: number;
  readonly size: number;
  readonly offset: number;
}

/** One archive being written: entries one after another, then the directory. */
export interface ArchiveWriter {
  /** Adds an entry of the bytes given. */
  addBytes(name: string, data: Uint8Array): Promise<void>;
  /** Adds an entry of a file's bytes, streamed; `onBytes` hears each chunk; an abort of `signal` rejects. */
  addFile(
    name: string,
    path: string,
    signal: AbortSignal,
    onBytes: (bytes: number) => void,
  ): Promise<void>;
  /** Writes the directory and closes the file; answers its size. */
  close(): Promise<number>;
  /** Closes the file as it is (the caller removes it). */
  abort(): Promise<void>;
}

const localHeader = (name: Buffer): Buffer => {
  const header = Buffer.alloc(LOCAL_SIZE + name.length + LOCAL_EXTRA);
  header.writeUInt32LE(LOCAL, 0);
  header.writeUInt16LE(VERSION, 4);
  header.writeUInt16LE(UTF8_NAMES, 6);
  header.writeUInt32LE(FULL32, 18);
  header.writeUInt32LE(FULL32, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(LOCAL_EXTRA, 28);
  name.copy(header, LOCAL_SIZE);
  header.writeUInt16LE(ZIP64_TAG, LOCAL_SIZE + name.length);
  header.writeUInt16LE(16, LOCAL_SIZE + name.length + 2);
  return header;
};

const centralRecord = ({ name, crc, size, offset }: Written): Buffer => {
  const record = Buffer.alloc(CENTRAL_SIZE + name.length + CENTRAL_EXTRA);
  record.writeUInt32LE(CENTRAL, 0);
  record.writeUInt16LE(VERSION, 4);
  record.writeUInt16LE(VERSION, 6);
  record.writeUInt16LE(UTF8_NAMES, 8);
  record.writeUInt32LE(crc, 16);
  record.writeUInt32LE(FULL32, 20);
  record.writeUInt32LE(FULL32, 24);
  record.writeUInt16LE(name.length, 28);
  record.writeUInt16LE(CENTRAL_EXTRA, 30);
  record.writeUInt32LE(FULL32, 42);
  name.copy(record, CENTRAL_SIZE);
  const extra = CENTRAL_SIZE + name.length;
  record.writeUInt16LE(ZIP64_TAG, extra);
  record.writeUInt16LE(24, extra + 2);
  record.writeBigUInt64LE(BigInt(size), extra + 4);
  record.writeBigUInt64LE(BigInt(size), extra + 12);
  record.writeBigUInt64LE(BigInt(offset), extra + 20);
  return record;
};

const ending = (count: number, start: number, length: number): Buffer => {
  const tail = Buffer.alloc(END64_SIZE + LOCATOR64_SIZE + END_SIZE);
  tail.writeUInt32LE(END64, 0);
  tail.writeBigUInt64LE(BigInt(END64_SIZE - 12), 4);
  tail.writeUInt16LE(VERSION, 12);
  tail.writeUInt16LE(VERSION, 14);
  tail.writeBigUInt64LE(BigInt(count), 24);
  tail.writeBigUInt64LE(BigInt(count), 32);
  tail.writeBigUInt64LE(BigInt(length), 40);
  tail.writeBigUInt64LE(BigInt(start), 48);
  tail.writeUInt32LE(LOCATOR64, END64_SIZE);
  tail.writeBigUInt64LE(BigInt(start + length), END64_SIZE + 8);
  tail.writeUInt32LE(1, END64_SIZE + 16);
  const end = END64_SIZE + LOCATOR64_SIZE;
  tail.writeUInt32LE(END, end);
  tail.writeUInt16LE(FULL16, end + 8);
  tail.writeUInt16LE(FULL16, end + 10);
  tail.writeUInt32LE(FULL32, end + 12);
  tail.writeUInt32LE(FULL32, end + 16);
  return tail;
};

/** Writes the facts of an entry whose bytes are now written into its local header. */
const settle = async (handle: FileHandle, entry: Written): Promise<void> => {
  const crc = Buffer.alloc(4);
  crc.writeUInt32LE(entry.crc);
  await handle.write(crc, 0, 4, entry.offset + 14);
  const sizes = Buffer.alloc(16);
  sizes.writeBigUInt64LE(BigInt(entry.size), 0);
  sizes.writeBigUInt64LE(BigInt(entry.size), 8);
  await handle.write(sizes, 0, 16, entry.offset + LOCAL_SIZE + entry.name.length + 4);
};

/** Starts an archive at `file`, which must not exist (it is never replaced). */
export const createArchive = async (file: string): Promise<ArchiveWriter> => {
  const handle = await open(file, 'wx');
  const entries: Written[] = [];
  let at = 0;
  const append = async (bytes: Uint8Array): Promise<void> => {
    await handle.write(bytes, 0, bytes.length, at);
    at += bytes.length;
  };
  const begin = async (name: string): Promise<{ label: Buffer; offset: number }> => {
    const label = Buffer.from(name, 'utf8');
    const offset = at;
    await append(localHeader(label));
    return { label, offset };
  };
  const finish = async (
    label: Buffer,
    offset: number,
    crc: number,
    size: number,
  ): Promise<void> => {
    const entry = { name: label, crc, size, offset };
    await settle(handle, entry);
    entries.push(entry);
  };
  return {
    addBytes: async (name, data) => {
      const { label, offset } = await begin(name);
      await append(data);
      await finish(label, offset, crc32(data), data.length);
    },
    addFile: async (name, path, signal, onBytes) => {
      const { label, offset } = await begin(name);
      let crc = 0;
      let size = 0;
      for await (const chunk of createReadStream(path, { signal })) {
        const bytes = chunk as Buffer;
        await append(bytes);
        crc = crc32(bytes, crc);
        size += bytes.length;
        onBytes(bytes.length);
      }
      await finish(label, offset, crc, size);
    },
    close: async () => {
      const start = at;
      const directory = Buffer.concat(entries.map(centralRecord));
      await append(directory);
      await append(ending(entries.length, start, directory.length));
      await handle.close();
      return at;
    },
    abort: () => handle.close(),
  };
};

/** One entry of an archive: where its bytes are, how many, and their CRC-32. */
export interface ArchiveEntry {
  readonly name: string;
  readonly size: number;
  readonly crc: number;
  readonly offset: number;
}

/** An archive opened for reading. */
export interface ArchiveReader {
  readonly entries: ReadonlyMap<string, ArchiveEntry>;
  /** An entry's bytes, checked by size and CRC-32. @throws {AppError} `INVALID_INPUT` (`format`) when absent, too large or damaged */
  bytes(name: string): Promise<Buffer>;
  /** An entry's bytes as a stream that fails when they do not match the entry; `onBytes` hears each chunk. */
  stream(name: string, onBytes: (bytes: number) => void): Promise<Readable>;
}

/** Reads the zip64 ending: the directory's place and its count. */
const directoryOf = async (handle: FileHandle, file: string) => {
  const { size } = await handle.stat();
  const tailSize = END64_SIZE + LOCATOR64_SIZE + END_SIZE;
  if (size < tailSize) {
    throw notOurs(file, 'it is too short');
  }
  const tail = Buffer.alloc(tailSize);
  await handle.read(tail, 0, tailSize, size - tailSize);
  if (tail.readUInt32LE(0) !== END64 || tail.readUInt32LE(END64_SIZE) !== LOCATOR64) {
    throw notOurs(file, 'it has no zip64 ending');
  }
  const count = Number(tail.readBigUInt64LE(32));
  const length = Number(tail.readBigUInt64LE(40));
  const start = Number(tail.readBigUInt64LE(48));
  if (start + length > size - tailSize) {
    throw notOurs(file, 'its directory is cut off');
  }
  return { count, length, start };
};

/** The entries of a directory's bytes. */
const entriesOf = (file: string, directory: Buffer, count: number): Map<string, ArchiveEntry> => {
  const entries = new Map<string, ArchiveEntry>();
  let at = 0;
  for (let index = 0; index < count; index += 1) {
    if (
      at + CENTRAL_SIZE + CENTRAL_EXTRA > directory.length ||
      directory.readUInt32LE(at) !== CENTRAL
    ) {
      throw notOurs(file, 'its directory is damaged');
    }
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const name = directory.toString('utf8', at + CENTRAL_SIZE, at + CENTRAL_SIZE + nameLength);
    const extra = at + CENTRAL_SIZE + nameLength;
    if (directory.readUInt16LE(at + 10) !== 0 || directory.readUInt16LE(extra) !== ZIP64_TAG) {
      throw notOurs(file, `${name} is not stored as this studio writes it`);
    }
    entries.set(name, {
      name,
      crc: directory.readUInt32LE(at + 16),
      size: Number(directory.readBigUInt64LE(extra + 4)),
      offset: Number(directory.readBigUInt64LE(extra + 20)),
    });
    at = extra + extraLength + directory.readUInt16LE(at + 32);
  }
  return entries;
};

/** Passes bytes on and fails the stream when they exceed or miss the entry's size or CRC-32. */
const checked = (
  file: string,
  entry: ArchiveEntry,
  onBytes: (bytes: number) => void,
): Transform => {
  let crc = 0;
  let size = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      crc = crc32(chunk, crc);
      size += chunk.length;
      onBytes(chunk.length);
      done(size > entry.size ? notOurs(file, `${entry.name} is longer than it says`) : null, chunk);
    },
    flush(done) {
      done(
        size === entry.size && crc === entry.crc ? null : notOurs(file, `${entry.name} is damaged`),
      );
    },
  });
};

/**
 * Opens an archive this studio wrote. @throws {AppError} `INVALID_INPUT` (`format`) for any other file, `NOT_FOUND` when there is
 * no file
 */
export const openArchive = async (file: string): Promise<ArchiveReader> => {
  let handle: FileHandle;
  try {
    handle = await open(file, 'r');
  } catch (error) {
    throw new AppError('NOT_FOUND', `There is no file ${file}`, { cause: error });
  }
  let entries: Map<string, ArchiveEntry>;
  try {
    const { count, length, start } = await directoryOf(handle, file);
    const directory = Buffer.alloc(length);
    await handle.read(directory, 0, length, start);
    entries = entriesOf(file, directory, count);
  } finally {
    await handle.close();
  }
  const dataStart = async (entry: ArchiveEntry): Promise<number> => {
    const reading = await open(file, 'r');
    try {
      const header = Buffer.alloc(LOCAL_SIZE);
      await reading.read(header, 0, LOCAL_SIZE, entry.offset);
      if (header.readUInt32LE(0) !== LOCAL) {
        throw notOurs(file, `${entry.name} has no header`);
      }
      return entry.offset + LOCAL_SIZE + header.readUInt16LE(26) + header.readUInt16LE(28);
    } finally {
      await reading.close();
    }
  };
  const entryOf = (name: string): ArchiveEntry => {
    const entry = entries.get(name);
    if (entry === undefined) {
      throw notOurs(file, `it holds no ${name}`);
    }
    return entry;
  };
  const stream = async (name: string, onBytes: (bytes: number) => void): Promise<Readable> => {
    const entry = entryOf(name);
    const start = await dataStart(entry);
    const raw =
      entry.size === 0
        ? Readable.from([])
        : createReadStream(file, { start, end: start + entry.size - 1 });
    return raw.pipe(checked(file, entry, onBytes));
  };
  return {
    entries,
    stream,
    bytes: async (name) => {
      if (entryOf(name).size > MAX_JSON_ENTRY_BYTES) {
        throw notOurs(file, `${name} is too large`);
      }
      const chunks: Buffer[] = [];
      for await (const chunk of await stream(name, () => undefined)) {
        chunks.push(chunk as Buffer);
      }
      return Buffer.concat(chunks);
    },
  };
};
