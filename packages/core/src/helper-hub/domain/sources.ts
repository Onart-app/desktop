import { pinnedUrl } from '../../hub/index.ts';
import { isKindFile } from './kinds.ts';
import { birefnetRefusal, upscalerReason } from './rules.ts';

import type { HelperEntry, HelperEntryPicture } from './entry.ts';
import type { HubRepoRaw } from '../../hub/index.ts';

// What each source says, as entries: OpenModelDB's list, a Hugging Face repo, a GitHub tree. Pure; infra reads the network and
// shapes the raw answers (`OpenModelRaw`, `GitTreeRaw`, `HubRepoRaw`).

/** One file of an OpenModelDB model: the platform, the type, the size and hash, and every address it is offered at. */
export interface OpenModelResource {
  readonly platform: string;
  readonly type: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly urls: readonly string[];
}

/** One model of `openmodeldb.info/api/v1/models.json` as the studio reads it. */
export interface OpenModelRaw {
  /** The key of the model in the list: the last segment of its page. */
  readonly id: string;
  readonly name: string;
  readonly author?: string | undefined;
  readonly license?: string | undefined;
  readonly tags: readonly string[];
  readonly description?: string | undefined;
  readonly date?: string | undefined;
  readonly architecture?: string | undefined;
  readonly scale?: number | undefined;
  readonly resources: readonly OpenModelResource[];
  /** The model's before-and-after pairs and single pictures, in the list's order, each at an address the studio may fetch. */
  readonly pictures?: readonly HelperEntryPicture[] | undefined;
}

/** A GitHub repo's tree at a commit: each file's size and git blob id (no sha256). */
export interface GitTreeRaw {
  /** `<owner>/<repo>`. */
  readonly repo: string;
  /** The 40-hex commit the tree was read at; downloads are pinned to it. */
  readonly commit: string;
  readonly files: readonly {
    readonly path: string;
    readonly bytes: number;
    readonly blob: string;
  }[];
}

/** The addresses a file is fetched from: a GitHub release asset, or a file of a Hugging Face repo. Anything else is a page to open. */
const GITHUB_RELEASE =
  /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/download\/[\w.+-]+\/[\w.+-]+$/;
const HUGGING_FACE_FILE =
  /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[\w.-]+\/[^?#\s]+$/;

/** The first address of `urls` the studio can download from, with a Hugging Face `?download=true` dropped. */
function directUrl(urls: readonly string[]): string | undefined {
  return urls
    .map((url) => url.replace(/\?download=true$/, ''))
    .find((url) => GITHUB_RELEASE.test(url) || HUGGING_FACE_FILE.test(url));
}

/** The last segment of an address, decoded. */
const lastSegment = (url: string): string => {
  const segment = new URL(url).pathname.split('/').at(-1) ?? '';
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** A weight file of an OpenModelDB model: PyTorch, of a type the upscalers' folder reads. */
const weightOf = (model: OpenModelRaw): OpenModelResource | undefined =>
  model.resources.find(
    (resource) => resource.platform === 'pytorch' && isKindFile('upscaler', `.${resource.type}`),
  );

/** The kind a list's model of `scale` is: a ×1 model enlarges nothing, it cleans the frame (a restorer); any other, or a scale the list does not give, is an upscaler. */
const kindOfScale = (scale: number | undefined): 'restorer' | 'upscaler' =>
  scale === 1 ? 'restorer' : 'upscaler';

/**
 * `entry` as the scale rule has it: an OpenModelDB entry cached before the rule held a ×1 model as an upscaler, and reads as a restorer
 * from the cache too, so a list that cannot be refreshed offers no cleaner as an upscaler.
 */
export const classedByScale = (entry: HelperEntry): HelperEntry =>
  entry.source === 'openmodeldb' && entry.kind !== kindOfScale(entry.scale)
    ? { ...entry, kind: kindOfScale(entry.scale) }
    : entry;

/** An OpenModelDB model as an entry of the kind its scale says; one whose files are a drive link or ONNX only is a row with no file to fetch. */
function modelEntry(model: OpenModelRaw): HelperEntry {
  const weight = weightOf(model);
  const url = weight === undefined ? undefined : directUrl(weight.urls);
  const named = url === undefined ? undefined : lastSegment(url);
  const file =
    named !== undefined && isKindFile('upscaler', named)
      ? named
      : `${model.id}.${weight?.type ?? 'pth'}`;
  return {
    kind: kindOfScale(model.scale),
    file,
    name: model.name,
    source: 'openmodeldb',
    author: model.author,
    license: model.license,
    architecture: model.architecture,
    scale: model.scale,
    tags: model.tags,
    date: model.date,
    description: model.description,
    page: `https://openmodeldb.info/models/${model.id}`,
    ...(model.pictures === undefined || model.pictures.length === 0
      ? {}
      : { pictures: model.pictures }),
    ...(weight === undefined ? {} : { bytes: weight.bytes, sha256: weight.sha256 }),
    ...(weight !== undefined && url !== undefined
      ? { fetch: { url, bytes: weight.bytes, sha256: weight.sha256 } }
      : {}),
    ...upscalerReason(model.architecture),
  };
}

/** The upscaler and restorer entries of OpenModelDB's list, in the list's order. */
export const entriesOfOpenModelDb = (models: readonly OpenModelRaw[]): HelperEntry[] =>
  models.map(modelEntry);

const TAESD_DECODER = /^tae[a-z0-9_]*_decoder\.pth$/;
const TAESD_PAGE = 'https://github.com/madebyollin/taesd';

/** The preview decoders of `madebyollin/taesd`'s tree: each `tae*_decoder.pth` at the tree's commit, checked by its git blob id. */
export const entriesOfDecoderTree = (tree: GitTreeRaw): HelperEntry[] =>
  tree.files
    .filter((file) => TAESD_DECODER.test(file.path))
    .map((file): HelperEntry => ({
      kind: 'preview-decoder',
      file: file.path,
      name: file.path.replace(/_decoder\.pth$/, ''),
      source: 'github',
      author: 'madebyollin',
      license: 'MIT',
      tags: [],
      bytes: file.bytes,
      page: TAESD_PAGE,
      fetch: {
        url: `https://github.com/${tree.repo}/raw/${tree.commit}/${file.path}`,
        bytes: file.bytes,
        gitBlob: file.blob,
      },
    }));

const LIGHT_TAE = /^lighttae[a-z0-9_]*\.safetensors$/;

/** The decoders `lightx2v/Autoencoders` keeps (`lighttae*.safetensors`, the video decoders Anima and Qwen-Image 2512 read), each at the repo's commit. */
export function entriesOfLightTae(repo: HubRepoRaw): HelperEntry[] {
  const revision = repo.sha;
  return repo.siblings.flatMap((sibling): HelperEntry[] => {
    const { path, bytes, sha256 } = sibling;
    if (!LIGHT_TAE.test(path) || bytes === undefined || sha256 === undefined) {
      return [];
    }
    return [
      {
        kind: 'preview-decoder',
        file: path,
        name: path.replace(/\.safetensors$/, ''),
        source: 'huggingface',
        author: repo.author,
        license: repo.license,
        tags: [],
        bytes,
        sha256,
        page: `https://huggingface.co/${repo.id}`,
        ...(revision === undefined
          ? {}
          : { fetch: { url: pinnedUrl(repo.id, revision, path), bytes, sha256 } }),
      },
    ];
  });
}

/** The repo ComfyUI's own template names, whose file lies flat in the folder (`birefnet.safetensors`). */
const FLAT_REPO = 'Comfy-Org/BiRefNet';

/** Where a repo's file lies under a kind's folder: flat for {@link FLAT_REPO}, else under `hf/<owner>/<repo>/`, so two repos never clash. */
function placeOf(repo: string, path: string): string {
  const name = path.split('/').at(-1) ?? path;
  return repo === FLAT_REPO ? name : `hf/${repo}/${name}`;
}

/** The stem of a path's file name. */
const stemOf = (path: string): string => (path.split('/').at(-1) ?? path).replace(/\.[^.]+$/, '');

/** The `gated` mark of an entry whose Hugging Face repo is gated: the row is listed, locked until a token is stored. */
const gatedField = (repo: HubRepoRaw): { gated?: true } => (repo.gated ? { gated: true } : {});

/** The cut-out entries of a BiRefNet repo: each `.safetensors`, judged by its header (`headers` by path; a missing header is unjudged). */
export function entriesOfBirefnet(
  repo: HubRepoRaw,
  headers: ReadonlyMap<string, unknown>,
): HelperEntry[] {
  const weights = repo.siblings.filter((sibling) => sibling.path.endsWith('.safetensors'));
  const repoName = repo.id.split('/')[1] ?? repo.id;
  return weights.map((sibling): HelperEntry => {
    const header = headers.get(sibling.path);
    const refusal = header === undefined ? undefined : birefnetRefusal(header);
    const { path, bytes, sha256 } = sibling;
    return {
      kind: 'cutout',
      file: placeOf(repo.id, path),
      name: weights.length === 1 ? repoName : `${repoName} ${stemOf(path)}`,
      source: 'huggingface',
      author: repo.author,
      license: repo.license,
      tags: [],
      date: repo.lastModified,
      bytes,
      sha256,
      page: `https://huggingface.co/${repo.id}`,
      fetch: { repo: repo.id, path },
      ...gatedField(repo),
      ...(refusal === undefined ? {} : { reason: 'not-a-model' as const, detail: refusal }),
    };
  });
}

/** The upscaler entries of a Hugging Face repo with the `spandrel` tag: each weight file, with no size or hash until the repo is read at download. */
export function entriesOfSpandrelRepo(repo: HubRepoRaw): HelperEntry[] {
  const files = repo.siblings.filter(
    (sibling) =>
      isKindFile('upscaler', sibling.path) &&
      !sibling.path.split('/').some((part) => part.startsWith('.')),
  );
  const repoName = repo.id.split('/')[1] ?? repo.id;
  return files.map((sibling): HelperEntry => ({
    kind: 'upscaler',
    file: placeOf(repo.id, sibling.path),
    name: files.length === 1 ? repoName : `${repoName} ${stemOf(sibling.path)}`,
    source: 'huggingface',
    author: repo.author,
    license: repo.license,
    tags: repo.tags.filter((tag) => !tag.includes(':') && tag !== 'spandrel'),
    date: repo.lastModified,
    page: `https://huggingface.co/${repo.id}`,
    fetch: { repo: repo.id, path: sibling.path },
    ...gatedField(repo),
    bytes: sibling.bytes,
    sha256: sibling.sha256,
  }));
}
