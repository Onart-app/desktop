import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';

/** What an archive entry is, as far as an unpack cares: a file or a folder is fine, a link or a device is not. */
export type TarKind = 'file' | 'dir' | 'other';

/** One entry of a tar archive. `data` is kept only when the reader is asked for it. */
export interface TarEntry {
  readonly path: string;
  readonly kind: TarKind;
  readonly size: number;
  readonly data?: Buffer;
}

const BLOCK = 512;

/** The field of a header block as text, up to its first NUL. */
const text = (block: Buffer, from: number, length: number): string => {
  const end = block.indexOf(0, from);
  return block.toString('utf8', from, end < 0 || end > from + length ? from + length : end);
};

/** The octal number of a header field; NaN for a base-256 one (its high bit set), which this reader does not read. */
const octal = (block: Buffer, from: number, length: number): number =>
  (block[from] ?? 0) >= 0x80
    ? Number.NaN
    : Number.parseInt(text(block, from, length).trim() || '0', 8);

/** Why a header block is not one this reader reads as `tar.exe` does, or undefined: a sum that is not its own, a size it cannot read. */
const headerProblem = (block: Buffer): string | undefined => {
  let unsigned = 0;
  let signed = 0;
  for (let at = 0; at < BLOCK; at += 1) {
    const byte = at >= 148 && at < 156 ? 0x20 : (block[at] ?? 0);
    unsigned += byte;
    signed += byte >= 0x80 ? byte - 0x100 : byte;
  }
  const sum = octal(block, 148, 8);
  if (sum !== unsigned && sum !== signed) return 'a header whose checksum is wrong';
  const size = octal(block, 124, 12);
  return Number.isSafeInteger(size) && size >= 0
    ? undefined
    : 'a header whose size is not plain octal';
};

/**
 * The pax records a source archive may carry (GitHub's carry `comment` in the global header and `path` for a long name). Any
 * other record (a `size`, a `linkpath`, a sparse map, a vendor's) changes how `tar.exe` reads the entry while this reader would
 * not, so the archive is refused.
 */
const PAX_KEYS = new Set([
  'path',
  'comment',
  'mtime',
  'atime',
  'ctime',
  'uid',
  'gid',
  'uname',
  'gname',
]);

/** The largest pax or long-name header read (a name is short; a bigger one is no source of ours). */
const MAX_META_BYTES = 64 * 1024;

/** The records of a pax header (`<length> <key>=<value>\n`). @throws Error for a malformed one or a key not in {@link PAX_KEYS} */
const paxRecords = (data: Buffer): Map<string, string> => {
  const records = new Map<string, string>();
  let at = 0;
  while (at < data.length) {
    const space = data.indexOf(0x20, at);
    const length = Number.parseInt(data.toString('utf8', at, space), 10);
    if (space < 0 || !(length > 0) || at + length > data.length) {
      throw new Error('a malformed pax header');
    }
    const record = data.toString('utf8', space + 1, at + length - 1);
    const equals = record.indexOf('=');
    const key = equals < 0 ? record : record.slice(0, equals);
    if (!PAX_KEYS.has(key)) throw new Error(`a pax record ${JSON.stringify(key)} it does not read`);
    records.set(key, record.slice(equals + 1));
    at += length;
  }
  return records;
};

/** The headers whose body is read: pax (global and per entry) and GNU long names. */
const META_FLAGS = new Set(['g', 'x', 'L']);

/** Whether a header is POSIX ustar, whose `prefix` field heads the name (in GNU's and v7's that place holds other fields). */
const isUstar = (block: Buffer): boolean => block.toString('latin1', 257, 263) === 'ustar\0';

/** The entry kind of a ustar type flag. */
const kindOf = (flag: string): TarKind =>
  flag === '0' || flag === '' || flag === '\0' || flag === '7'
    ? 'file'
    : flag === '5'
      ? 'dir'
      : 'other';

/** Accumulates the bytes of a gunzipped stream into blocks and walks the headers. */
class TarWalker {
  readonly entries: TarEntry[] = [];
  private pending: Buffer = Buffer.alloc(0);
  private header: Buffer | undefined;
  private body: Buffer[] = [];
  private left = 0;
  private longName: string | undefined;
  private ended = false;
  private keepBody = false;

  private readonly keepData: boolean;

  constructor(keepData: boolean) {
    this.keepData = keepData;
  }

  push(chunk: Buffer): void {
    this.pending = this.pending.length === 0 ? chunk : Buffer.concat([this.pending, chunk]);
    while (!this.ended && this.step()) {
      // each step eats a header or a piece of body
    }
  }

  private step(): boolean {
    if (this.header === undefined) {
      if (this.pending.length < BLOCK) return false;
      const block = this.pending.subarray(0, BLOCK);
      this.pending = this.pending.subarray(BLOCK);
      if (block.every((byte) => byte === 0)) {
        this.ended = true;
        return false;
      }
      this.open(block);
      if (this.left > 0) return true;
    }
    if (this.left > 0) {
      const take = Math.min(this.left, this.pending.length);
      if (take === 0) return false;
      if (this.keepBody) this.body.push(this.pending.subarray(0, take));
      this.pending = this.pending.subarray(take);
      this.left -= take;
      if (this.left > 0) return false;
    }
    this.finishEntry();
    return true;
  }

  /** Takes `block` as the next header: checked, and its body to read (kept only for a pax or long-name header, or on demand). */
  private open(block: Buffer): void {
    const problem = headerProblem(block);
    if (problem !== undefined) throw new Error(problem);
    this.header = Buffer.from(block);
    const size = octal(block, 124, 12);
    const meta = META_FLAGS.has(String.fromCharCode(block[156] ?? 0));
    if (meta && size > MAX_META_BYTES) throw new Error('an oversized pax or long-name header');
    this.keepBody = this.keepData || meta;
    this.left = Math.ceil(size / BLOCK) * BLOCK;
    this.body = [];
  }

  /** Reads a pax or long-name header's body; false for any other header. */
  private readMeta(flag: string, data: Buffer): boolean {
    if (flag === 'g') {
      paxRecords(data);
      return true;
    }
    if (flag !== 'x' && flag !== 'L') return false;
    const name = flag === 'x' ? paxRecords(data).get('path') : text(data, 0, data.length);
    if (name === undefined) return true;
    // `tar.exe` and this reader would not agree on which of two names wins
    if (this.longName !== undefined) throw new Error('an entry named twice');
    this.longName = name;
    return true;
  }

  private finishEntry(): void {
    const header = this.header;
    this.header = undefined;
    if (header === undefined) return;
    const size = octal(header, 124, 12);
    const flag = String.fromCharCode(header[156] ?? 0);
    const data = Buffer.concat(this.body).subarray(0, size);
    if (this.readMeta(flag, data)) return;
    const prefix = isUstar(header) ? text(header, 345, 155) : '';
    const named = text(header, 0, 100);
    const path = this.longName ?? (prefix === '' ? named : `${prefix}/${named}`);
    this.longName = undefined;
    this.entries.push({
      path,
      kind: kindOf(flag),
      size,
      ...(this.keepData && flag !== '5' ? { data } : {}),
    });
  }
}

/**
 * The entries of a `.tar.gz`, read in the process (no `tar.exe`): the unpack checks every name and kind before any file is
 * written. Handles ustar, pax (GitHub's `pax_global_header` and long paths) and GNU long names.
 */
export const readTarGz = async (file: string, keepData = false): Promise<TarEntry[]> => {
  const walker = new TarWalker(keepData);
  const stream = createReadStream(file).pipe(createGunzip());
  for await (const chunk of stream) walker.push(chunk as Buffer);
  return walker.entries;
};

/**
 * Why an entry of an archive that is unpacked into a folder, its first component stripped, must be refused, or undefined when it
 * is fine: a link or device, an absolute or drive path, a backslash, or a `..` that leaves the folder.
 */
export const entryProblem = (entry: Pick<TarEntry, 'path' | 'kind'>): string | undefined => {
  if (entry.kind === 'other') return `${entry.path} is a link or a device`;
  const path = entry.path;
  // a colon anywhere: a drive after the stripped top folder (`top/C:/x`) or an NTFS stream (`main.py:x`) the file check never reads
  if (path.includes('\\') || path.startsWith('/') || path.includes(':') || path.includes('\0')) {
    return `${path} is not a relative path`;
  }
  return path.split('/').includes('..') ? `${path} leaves its folder` : undefined;
};

/** The entry's path inside the unpacked folder (the archive's top folder stripped), or undefined for the top folder itself. */
export const strippedPath = (entry: TarEntry): string | undefined => {
  const rest = entry.path
    .split('/')
    .slice(1)
    .filter((part) => part !== '' && part !== '.');
  return rest.length === 0 ? undefined : rest.join('/');
};
