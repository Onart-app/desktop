import {
  CIVITAI_IMAGE_HOST,
  civitaiModelOf,
  civitaiVersionOf,
  providerOfRepo,
} from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { realPrompt } from './marks.ts';

import type { AppError } from '@onart/contracts';
import type { HubRepoRaw, HubSiblingRaw, HubWidgetRaw } from './types.ts';

const SHA256 = /^[0-9a-f]{64}$/;
const HUGGING_FACE = 'https://huggingface.co';
const CIVITAI = 'https://civitai.com';

/** A file of a repo that can be downloaded: it has a whole size above zero and an LFS sha256. */
export interface DownloadableFile {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  /** The base model the file is for, when its source says so per file (`HubSiblingRaw.base`). */
  readonly base?: string;
}

/**
 * The sibling as a file the studio can offer, or `undefined`: its name ends in `extension` (case-insensitive, with the
 * dot: `.safetensors`), no path segment starts with a dot, it has a whole size above zero and an LFS sha256. A README, a
 * file of another kind or one the API gave without a hash is not one.
 */
export function downloadableFile(
  sibling: HubSiblingRaw,
  extension: string,
): DownloadableFile | undefined {
  const { path, bytes, sha256, base } = sibling;
  const fine =
    path.toLowerCase().endsWith(extension) && !path.split('/').some((part) => part.startsWith('.'));
  if (!fine || bytes === undefined || !Number.isInteger(bytes) || bytes <= 0) {
    return undefined;
  }
  return sha256 !== undefined && SHA256.test(sha256)
    ? { path, bytes, sha256, ...(base === undefined ? {} : { base }) }
    : undefined;
}

/**
 * What a file placed by hand and a hub file share when the first is the second: the last segment of the path (whatever its
 * separators) folded to lower case, and the size. A hand-placed file is found by it before the studio has read its hash.
 */
export const sameFileKey = (path: string, bytes: number): string =>
  `${(path.split(/[\\/]/).at(-1) ?? path).toLowerCase()}\u0000${String(bytes)}`;

/** The files of a repo the studio can offer ({@link downloadableFile}), in the repo's order. */
export function downloadableFiles(
  siblings: readonly HubSiblingRaw[],
  extension: string,
): DownloadableFile[] {
  return siblings.flatMap((sibling) => downloadableFile(sibling, extension) ?? []);
}

/** Where a downloaded file goes, below a catalog's own folder. */
export interface InstallPlace {
  /** Under the catalog's folder, `/` separators: `hf/<owner>/<repo>[/<dirs>]`. */
  readonly dir: string;
  /** The file name as saved (the last segment of the path). */
  readonly name: string;
}

/** One path segment of a folder: the `ModelSource` folder rule plus Windows' trailing dot and device names. */
const FOLDER_SEGMENT = /^[\w.-]+$/;
/** What Windows refuses in a file name, plus both separators. */
// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused here
const BAD_NAME_CHARS = /[<>:"|?*\\/\u0000-\u001F]/;
const DEVICE_NAMES = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;

const pathRefused = (repo: string, path: string, why: string): AppError =>
  conflictRefusal('path', `Cannot save ${path} of ${repo}: ${why}`, { repo, path });

const unusualSegment = (segment: string): boolean =>
  segment === '.' ||
  segment === '..' ||
  segment.endsWith('.') ||
  segment.endsWith(' ') ||
  DEVICE_NAMES.test(segment);

/**
 * Where a file of a repo is saved: `hf/<owner>/<repo>/<dirs of the path>` (a Civitai model: `civitai/<model id>/<version id>`) below the
 * catalog's folder, so two repos (or two folders of one repo) never clash. The repo id was validated by its schema; the path comes from the network, so every
 * segment is checked here. Each catalog puts its own folder and names around the result.
 * @throws {AppError} `CONFLICT` with `details.reason: 'path'` when the file does not end in `extension`, a folder segment is
 * outside `[\w.-]`, a segment is `.`, `..` or ends in a dot or space or is a Windows device name, or the file name holds
 * `<>:"|?*`, a control character or a separator.
 */
export function installPlace(repo: string, path: string, extension: string): InstallPlace {
  const segments = path.split('/');
  const name = segments.at(-1) ?? '';
  const dirs = segments.slice(0, -1);
  if (name === '' || !name.toLowerCase().endsWith(extension)) {
    throw pathRefused(repo, path, `not a ${extension} file`);
  }
  if (BAD_NAME_CHARS.test(name) || unusualSegment(name)) {
    throw pathRefused(repo, path, 'the file name is not one Windows can save');
  }
  const bad = dirs.find((dir) => !FOLDER_SEGMENT.test(dir) || unusualSegment(dir));
  if (bad !== undefined) {
    throw pathRefused(repo, path, `the folder ${JSON.stringify(bad)} is not a plain name`);
  }
  const [owner = '', repoPart = ''] = repo.split('/');
  const parts = [owner, repoPart, ...dirs];
  if (parts.some((part) => !FOLDER_SEGMENT.test(part) || unusualSegment(part))) {
    throw pathRefused(repo, path, 'the repo id is not a plain name');
  }
  return { dir: [...(providerOfRepo(repo) === 'civitai' ? [] : ['hf']), ...parts].join('/'), name };
}

/**
 * The immutable download URL of a file: `https://huggingface.co/<repo>/resolve/<revision>/<path>`, each path segment
 * percent-encoded. It matches contracts' pinned-URL rule, so a `ModelSource` accepts it. A Civitai file is pinned by its version:
 * `https://civitai.com/api/download/models/<version id>` (the path's first segment; the revision is not in it).
 */
export function pinnedUrl(repo: string, revision: string, path: string): string {
  const version = civitaiModelOf(repo) === undefined ? undefined : civitaiVersionOf(path);
  if (version !== undefined) {
    return `${CIVITAI}/api/download/models/${String(version)}`;
  }
  return `${HUGGING_FACE}/${repo}/resolve/${revision}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** A picture of a repo to show: its pinned URL and the prompt that made it, when the card says. */
export interface ImageCandidate {
  readonly url: string;
  readonly prompt?: string;
}

const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp)$/i;
const PREFERRED_FOLDERS = ['images/', 'samples/', 'assets/'] as const;
/** The words of an image file's name that say it is no sample: a QR or a messenger's code, a logo, a badge, an icon. */
const NOT_A_SAMPLE = new Set([
  'qr',
  'qrcode',
  'wechat',
  'weixin',
  'logo',
  'badge',
  'icon',
  'favicon',
]);

/** Whether a repo image file's name (its last segment, without the extension) holds a word that says it is no sample. */
function isNoSample(path: string): boolean {
  const name = (path.split('/').pop() ?? '').replace(IMAGE_EXTENSION, '');
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => NOT_A_SAMPLE.has(word));
}

/** A Civitai picture's URL as it is (its address holds the picture's id, which never changes); `undefined` for another host or a non-https address. */
function civitaiPicture(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === CIVITAI_IMAGE_HOST
      ? parsed.href
      : undefined;
  } catch {
    // not an address: no picture
    return undefined;
  }
}

/** A widget picture URL of this repo, moved from `main` to the revision; `undefined` for any other host or repo. */
function pinWidgetUrl(url: string | undefined, repo: string, revision: string): string | undefined {
  if (url === undefined) {
    return undefined;
  }
  if (providerOfRepo(repo) === 'civitai') {
    return civitaiPicture(url);
  }
  const prefix = `${HUGGING_FACE}/${repo}/resolve/`;
  if (!url.startsWith(prefix)) {
    return undefined;
  }
  const rest = url.slice(prefix.length);
  const slash = rest.indexOf('/');
  const file = slash < 0 ? '' : rest.slice(slash + 1);
  if (
    file === '' ||
    /[?#\s]/.test(file) ||
    !IMAGE_EXTENSION.test(file) ||
    file.split('/').includes('..')
  ) {
    return undefined;
  }
  return `${prefix}${revision}/${file}`;
}

const preferredRank = (path: string): number => {
  const rank = PREFERRED_FOLDERS.findIndex((folder) => path.toLowerCase().startsWith(folder));
  return rank < 0 ? PREFERRED_FOLDERS.length : rank;
};

/**
 * The pictures to show for a repo, all pinned to `revision` and all on huggingface.co/<repo>: first the
 * card's widget examples (`resolve/main/` becomes `resolve/<revision>/`, a foreign host or another repo is dropped),
 * then image files of the repo preferring `images/`, `samples/`, `assets/`, skipping a file whose name holds the whole word `qr`, `qrcode`,
 * `wechat`, `weixin`, `logo`, `badge`, `icon` or `favicon` (a code, a logo: no sample). A URL is listed once.
 */
export function imageCandidates(input: {
  widget: readonly HubWidgetRaw[];
  siblings: readonly HubSiblingRaw[];
  repo: string;
  revision: string;
}): ImageCandidate[] {
  const { widget, siblings, repo, revision } = input;
  const found = new Map<string, ImageCandidate>();
  for (const item of widget) {
    const url = pinWidgetUrl(item.image, repo, revision);
    const prompt = realPrompt(item.prompt);
    if (url !== undefined && !found.has(url)) {
      found.set(url, prompt === undefined ? { url } : { url, prompt });
    }
  }
  const files = siblings
    .map((sibling) => sibling.path)
    .filter(
      (path) =>
        IMAGE_EXTENSION.test(path) &&
        !path.split('/').some((part) => part.startsWith('.')) &&
        !isNoSample(path),
    )
    .map((path, order) => ({ path, order, rank: preferredRank(path) }))
    .sort((a, b) => a.rank - b.rank || a.order - b.order);
  for (const { path } of files) {
    const url = pinnedUrl(repo, revision, path);
    if (!found.has(url)) {
      found.set(url, { url });
    }
  }
  return [...found.values()];
}

/** How long a repo detail without a known commit counts as current (the list call did not say its `sha`). */
const DETAIL_MAX_AGE_MS = 24 * 3_600_000;

/**
 * Whether a cached repo detail still describes the repo: its commit equals the list's `sha`, or, when the list did
 * not give one, the detail is younger than {@link DETAIL_MAX_AGE_MS}.
 */
export function detailIsCurrent(input: {
  detail: Pick<HubRepoRaw, 'sha'>;
  fetchedAt: number;
  listed: Pick<HubRepoRaw, 'sha'>;
  now: number;
}): boolean {
  const { detail, listed } = input;
  return listed.sha === undefined
    ? input.now - input.fetchedAt < DETAIL_MAX_AGE_MS
    : detail.sha === listed.sha;
}
