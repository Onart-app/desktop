/**
 * Fake engine sources for the installer's tests: small `.tar.gz` archives of ComfyUI and one node pack made in memory, the pins
 * and file lists that describe them, and a `fetch` that serves them without a network. Used by `fake-machine.ts` and the
 * install tests; not part of the API.
 */
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

import { fileListFile, PINS_FILE } from './engine-pins.ts';

import type { EnginePins, FileList } from './engine-pins.ts';

/** One entry of a fake archive. */
export interface FakeEntry {
  readonly path: string;
  readonly data?: string;
  /** `5` a folder, `2` a symbolic link; default a file. */
  readonly type?: '0' | '2' | '5';
}

const BLOCK = 512;

const field = (text: string, length: number): Buffer => {
  const buffer = Buffer.alloc(length);
  buffer.write(text, 'utf8');
  return buffer;
};

/** One ustar header block (or pax header) for `flag`, `path` and `size`. */
export const tarHeader = (path: string, size: number, flag: string): Buffer => {
  const block = Buffer.alloc(BLOCK);
  field(path, 100).copy(block, 0);
  field('0000644\0', 8).copy(block, 100);
  field(`${size.toString(8).padStart(11, '0')}\0`, 12).copy(block, 124);
  field(`${(0).toString(8).padStart(11, '0')}\0`, 12).copy(block, 136);
  block.fill(0x20, 148, 156);
  block.write(flag, 156);
  block.write('ustar\0', 257);
  block.write('00', 263);
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return block;
};

/** `data` padded with NULs to whole blocks. */
export const padded = (data: Buffer): Buffer => {
  const rest = data.length % BLOCK;
  return rest === 0 ? data : Buffer.concat([data, Buffer.alloc(BLOCK - rest)]);
};

/** The records of a pax header with its length prefixes right. */
export const paxRecord = (record: string): Buffer => {
  let length = record.length + 3;
  while (String(length).length + 1 + record.length + 1 !== length) length += 1;
  return Buffer.from(`${String(length)} ${record}\n`);
};

/** A `.tar.gz` of `entries`, headed by a pax global header as GitHub's archives are. */
export const makeTarGz = (entries: readonly FakeEntry[]): Buffer => {
  const global = paxRecord('comment=0123456789abcdef');
  const parts: Buffer[] = [tarHeader('pax_global_header', global.length, 'g'), padded(global)];
  for (const entry of entries) {
    const data = Buffer.from(entry.data ?? '');
    const type = entry.type ?? '0';
    parts.push(
      tarHeader(entry.path, type === '0' ? data.length : 0, type),
      type === '0' ? padded(data) : Buffer.alloc(0),
    );
  }
  parts.push(Buffer.alloc(BLOCK * 2));
  return gzipSync(Buffer.concat(parts));
};

const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex');

/** One fake source: its archive and what it unpacks to. */
interface FakeSource {
  readonly url: string;
  readonly commit: string;
  readonly archive: Buffer;
  readonly list: FileList;
  /** The files it unpacks to (relative paths with their text). */
  readonly files: Readonly<Record<string, string>>;
}

/** Makes a source of the files `files` under the top folder `top` of the archive. */
const makeFakeSource = (
  url: string,
  commit: string,
  top: string,
  files: Readonly<Record<string, string>>,
): FakeSource => ({
  url,
  commit,
  files,
  archive: makeTarGz([
    { path: `${top}/`, type: '5' },
    ...Object.entries(files).map(([path, data]) => ({ path: `${top}/${path}`, data })),
  ]),
  list: {
    commit,
    files: Object.entries(files).map(([path, data]) => ({
      path,
      size: Buffer.byteLength(data),
      sha256: sha256(data),
    })),
  },
});

/** ComfyUI's tag in the fake pins. */
export const FAKE_COMFY_TAG = 'v0.44.2';
/** The node pack in the fake pins. */
export const FAKE_PACK_NAME = 'ComfyUI-GGUF';

/** Fake ComfyUI: the entry file and a requirements file `requirements.in` covers. */
export const FAKE_COMFY = makeFakeSource(
  'https://codeload.example/comfyanonymous/ComfyUI/tar.gz/e6515b16ed360b01bd6548bffaca193f88f181fb',
  'e6515b16ed360b01bd6548bffaca193f88f181fb',
  'ComfyUI-e6515b16',
  { 'main.py': '# comfy\n', 'requirements.txt': 'torch\nnumpy\n', 'comfy/model.py': '# model\n' },
);

/** Fake node pack. */
export const FAKE_PACK = makeFakeSource(
  'https://codeload.example/leejet/ComfyUI-GGUF/tar.gz/373048b8403a7820620065210a691263d4da0a61',
  '373048b8403a7820620065210a691263d4da0a61',
  'ComfyUI-GGUF-373048b8',
  { '__init__.py': '# gguf\n', LICENSE: 'Apache-2.0\n' },
);

const repoOf = (url: string): string => url.split('/').slice(3, 5).join('/');

/** The pins file that describes the fake sources. */
export const FAKE_PINS: EnginePins = {
  comfyui: {
    repo: repoOf(FAKE_COMFY.url),
    commit: FAKE_COMFY.commit,
    url: FAKE_COMFY.url,
    sha256: sha256(FAKE_COMFY.archive),
    size: FAKE_COMFY.archive.length,
    tag: FAKE_COMFY_TAG,
  },
  packs: [
    {
      name: FAKE_PACK_NAME,
      repo: repoOf(FAKE_PACK.url),
      commit: FAKE_PACK.commit,
      url: FAKE_PACK.url,
      sha256: sha256(FAKE_PACK.archive),
      size: FAKE_PACK.archive.length,
    },
  ],
};

/** The pins file and the file lists of the fake sources, as `path` to text, for a resources folder. */
export const fakePinFiles = (): Record<string, string> => ({
  [PINS_FILE]: `${JSON.stringify(FAKE_PINS, null, 2)}\n`,
  [fileListFile(FAKE_COMFY.commit).replaceAll('\\', '/')]: JSON.stringify(FAKE_COMFY.list),
  [fileListFile(FAKE_PACK.commit).replaceAll('\\', '/')]: JSON.stringify(FAKE_PACK.list),
});

/**
 * The bytes of a file of the fixture's Python pin and file lists: its own name as text, which is what those lists hash. Any other
 * URL has none.
 */
const fixtureFileBytes = (url: string): Buffer | undefined =>
  /^https:\/\/(files|mirror)\.example\//.test(url)
    ? Buffer.from(decodeURIComponent(url.slice(url.lastIndexOf('/') + 1)))
    : undefined;

/**
 * A `fetch` that serves the fake archives by their URL, and the files of the fixture's Python pin and file lists, and answers 404 to
 * any other; `archives` replaces the bytes of a URL (a repacked archive, a changed file).
 */
export const fakeFetch =
  (archives: Readonly<Record<string, Buffer>> = {}): typeof fetch =>
  (input) => {
    const url = input instanceof Request ? input.url : String(input);
    const known = [FAKE_COMFY, FAKE_PACK].find((source) => source.url === url);
    const bytes = archives[url] ?? known?.archive ?? fixtureFileBytes(url);
    return Promise.resolve(
      bytes === undefined
        ? new Response('not found', { status: 404 })
        : new Response(new Uint8Array(bytes), { status: 200 }),
    );
  };

/**
 * A `fetch` that serves what an install of the fake engine asks for (the fake archives and the files of the fixture's Python pin and
 * file lists, as {@link fakeFetch} does) and hands every other request to `other` (a test's own fake network).
 */
export const withFakeArchives =
  (other: typeof fetch): typeof fetch =>
  (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const ours =
      [FAKE_COMFY, FAKE_PACK].some((source) => source.url === url) ||
      fixtureFileBytes(url) !== undefined;
    return ours ? fakeFetch()(input, init) : other(input, init);
  };
