import { civitaiFilePath, civitaiRepoId } from '@onart/contracts';

import type { HubRepoRaw, HubSiblingRaw, HubWidgetRaw } from '../../hub/index.ts';

// Civitai's LoRAs as the hub kit reads a repo: a model is a repo `civitai/<model id>`, each version's primary
// safetensors file a sibling `<version id>/<file name>` with its size, SHA256 and base model, its trained words the card's
// `instance_prompt`, its pictures the widget's. Pure: the client (infra) parses Civitai's JSON into these shapes at its boundary.

/** One file of a Civitai version, as the client shapes it. */
export interface CivitaiFileRaw {
  readonly name: string;
  /** Civitai's size in kilobytes (1024 bytes, a fraction), as it gives it. */
  readonly sizeKB: number;
  readonly primary: boolean;
  /** `metadata.format` (`SafeTensor`, `PickleTensor` …), when given. */
  readonly format?: string;
  /** The SHA256 hash, as Civitai writes it (upper case). */
  readonly sha256?: string | undefined;
}

/** One picture of a Civitai version. */
export interface CivitaiImageRaw {
  readonly url: string;
  /** Civitai's browsing level of the picture (1 and 2 are for everyone); absent when it gave none, and then shown only on a model marked adult. */
  readonly nsfwLevel?: number;
  readonly prompt?: string;
}

/** One version of a Civitai model. */
export interface CivitaiVersionRaw {
  readonly id: number;
  /** Civitai's `baseModel` of the version (`SDXL 1.0`, `Flux.1 D`). */
  readonly baseModel: string;
  readonly trainedWords: readonly string[];
  readonly files: readonly CivitaiFileRaw[];
  readonly images: readonly CivitaiImageRaw[];
  /** The version is paid or in early access: its file cannot be had with a free key. */
  readonly earlyAccess: boolean;
}

/** What a model's licence fields allow commercially (`allowCommercialUse`): the uses Civitai lists. */
export type CivitaiCommercialUse = 'Image' | 'RentCivit' | 'Rent' | 'Sell';

/** One Civitai model (a list item or `GET /models/{id}`), as the client shapes it. Newest version first. */
export interface CivitaiModelRaw {
  readonly id: number;
  readonly name: string;
  /** The creator's user name. */
  readonly creator?: string;
  /** The description as Civitai writes it: HTML. */
  readonly description?: string;
  readonly nsfw: boolean;
  readonly downloads: number;
  readonly likes: number;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  /** `allowCommercialUse`; absent when the answer has none. */
  readonly commercial?: readonly CivitaiCommercialUse[] | undefined;
  readonly versions: readonly CivitaiVersionRaw[];
}

/** The most pictures a Civitai row carries. */
const IMAGE_CAP = 12;
/** Pictures of this browsing level or below are for everyone (PG, PG-13). */
const SAFE_LEVEL = 2;
const SAFETENSORS = /\.safetensors$/i;
const SHA256 = /^[0-9a-f]{64}$/;
const BYTES_PER_KB = 1024;

/**
 * The licence code of a model by what `allowCommercialUse` lists: `civitai-sell` (it may be sold), `civitai-use` (its images may
 * be sold or it rented out, not itself sold), `civitai-none` (no commercial use). `undefined` when the answer gave no such field.
 */
function civitaiLicenseOf(model: Pick<CivitaiModelRaw, 'commercial'>): string | undefined {
  const uses = model.commercial;
  if (uses === undefined) {
    return undefined;
  }
  return uses.includes('Sell') ? 'civitai-sell' : uses.length > 0 ? 'civitai-use' : 'civitai-none';
}

/** The file name Windows can save: every character outside `[\w.-]` becomes `_`. */
const savedName = (name: string): string => name.replaceAll(/[^\w.-]/g, '_');

/** The version's file to offer: its primary `.safetensors` (or its first `.safetensors` when none is marked primary) that has a hash and a size. */
function primaryFile(version: CivitaiVersionRaw): HubSiblingRaw | undefined {
  const safe = version.files.filter(
    (file) =>
      SAFETENSORS.test(file.name) && (file.format === undefined || /safetensor/i.test(file.format)),
  );
  const file =
    safe.find((one) => one.primary) ??
    (version.files.some((one) => one.primary) ? undefined : safe[0]);
  const sha256 = file?.sha256?.toLowerCase();
  const bytes = file === undefined ? 0 : Math.round(file.sizeKB * BYTES_PER_KB);
  if (file === undefined || sha256 === undefined || !SHA256.test(sha256) || bytes <= 0) {
    return undefined;
  }
  return {
    path: civitaiFilePath(version.id, savedName(file.name)),
    bytes,
    sha256,
    base: version.baseModel,
  };
}

/** The pictures of the versions that fit the row, in order and at most {@link IMAGE_CAP}: an adult picture only of a model Civitai marks adult. */
function widgetOf(model: CivitaiModelRaw, versions: readonly CivitaiVersionRaw[]): HubWidgetRaw[] {
  const pictures = versions
    .flatMap((version) => version.images)
    // a picture whose level Civitai did not give is not taken for one for everyone
    .filter((image) => model.nsfw || (image.nsfwLevel ?? Infinity) <= SAFE_LEVEL)
    .slice(0, IMAGE_CAP);
  return pictures.map((image) => ({
    image: image.url,
    ...(image.prompt === undefined ? {} : { prompt: image.prompt }),
  }));
}

/**
 * A Civitai model as a hub repo, or `undefined` when no version of it has a file the studio can offer (a version in early access,
 * one with no `.safetensors`, no SHA256 or no size has none). The repo's `sha` stands for its newest file: the first 40 hex digits of
 * that file's SHA256, so a changed file reads as a new revision. The list item and the model call give the same repo.
 */
export function civitaiRepoOf(model: CivitaiModelRaw): HubRepoRaw | undefined {
  const offered = model.versions.filter((version) => !version.earlyAccess);
  const files = offered.flatMap((version) => primaryFile(version) ?? []);
  const newest = files[0];
  if (newest?.sha256 === undefined) {
    return undefined;
  }
  const withFile = offered.filter((version) => primaryFile(version) !== undefined);
  const license = civitaiLicenseOf(model);
  return {
    id: civitaiRepoId(model.id),
    author: model.creator ?? 'civitai',
    ...(model.name.trim() === '' ? {} : { title: model.name.trim() }),
    likes: model.likes,
    downloads: model.downloads,
    ...(model.createdAt === undefined ? {} : { createdAt: model.createdAt }),
    ...(model.updatedAt === undefined ? {} : { lastModified: model.updatedAt }),
    tags: model.nsfw ? ['lora', 'nsfw'] : ['lora'],
    gated: false,
    ...(license === undefined ? {} : { license }),
    licenseLink: `https://civitai.com/models/${String(model.id)}`,
    instancePrompt: [...new Set(withFile.flatMap((version) => version.trainedWords))].join(', '),
    widget: widgetOf(model, withFile),
    siblings: files,
    sha: newest.sha256.slice(0, 40),
  };
}

/**
 * `{ base }` of a repo: the base model of its newest offered version (the first file; Civitai names one per version). A Hugging Face
 * repo's files name none (they tell theirs by header), so it carries nothing.
 */
export const baseField = (repo: Pick<HubRepoRaw, 'siblings'>): { base?: string } => {
  const base = repo.siblings[0]?.base;
  return base === undefined || base === '' ? {} : { base };
};
