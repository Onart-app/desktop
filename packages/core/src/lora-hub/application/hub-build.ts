import { providerOfRepo } from '@onart/contracts';

import {
  detailIsCurrent,
  flattenDoc,
  imageCandidates,
  imagePath,
  isNsfw,
  licenseClassField,
  mapLimit,
  needsKeyField,
  repoTitle,
  timestampOf,
  widgetPrompts,
} from '../../hub/index.ts';
import { baseField } from '../domain/civitai.ts';
import { loraFilesOf, safetensorsCount } from '../domain/files.ts';
import { kindOf } from '../domain/marks.ts';
import { appendLocalRows } from '../domain/local-rows.ts';
import { deriveHubTriggers } from '../domain/triggers.ts';
import { cachedHeaders, hubFilesOf, makeInstalledView } from './file-view.ts';
import { mergedFetch, mergedRepos } from './list-merge.ts';

import type { InstalledView, VerdictMemo } from './file-view.ts';
import type { HubListDeps } from './hub-list.ts';
import type { BaseList } from './list-source.ts';
import type { LoraHubCache } from './ports.ts';
import type { Cached, CachedRepo, HubDownloads, HubRepoRaw, KeySet } from '../../hub/index.ts';
import type { LoraRowMeta } from '../domain/facets.ts';
import type { HubFetchState, HubRepo, Manifest, Provider } from '@onart/contracts';

/** The rows of one model's list built once for its pages, with the freshness of the data and what the filters need besides a row. */
export interface BuiltList {
  readonly items: readonly HubRepo[];
  readonly fetch: HubFetchState;
  /** By repo id: the hub base the repo was listed under and whether it names trigger words. */
  readonly meta: ReadonlyMap<string, LoraRowMeta>;
  /** How many bases the list holds rows of (the manifest's hub bases and the Civitai names of its family): the `base` field is offered from two. */
  readonly bases: number;
  /** The providers the list draws on: Hugging Face, and Civitai where the family has a Civitai base name and Civitai is wired. */
  readonly sources: Provider[];
  /** The search text the rows come from; absent for the model's bases. The exact-name repo ranks first. */
  readonly search: string | undefined;
  /** By repo id: the repos whose detail or headers the filler still has to read; the list call hands it those of the rows it shows. */
  readonly fill: ReadonlyMap<string, HubRepoRaw>;
  /** What a repo's row is built from, kept so one repo's row can be built again alone. */
  readonly parts: BuiltParts;
}

/** The repos of a built list with the row each was shown as, and what the list was built from. */
interface BuiltParts {
  readonly from: BuildSource;
  readonly repos: readonly { repo: HubRepoRaw; base: string }[];
  readonly shown: readonly ShownRepo[];
}

/** One repo as `showRepo` shows it: its row, whether the filler has to read it, whether it names trigger words, its picture's key. */
type ShownRepo =
  | { item: HubRepo; needsFill: boolean; triggers: boolean; thumbKey: string | undefined }
  | undefined;

/** What one list call knows while it shows each repo. */
interface ShowContext {
  manifest: Manifest;
  /** The list the pictures of the rows belong to in the picture index. */
  scope: string;
  view: InstalledView;
  now: number;
  headerCap: number;
  verdicts: VerdictMemo;
  /** The Civitai models refused a download without a key, as this build read them. */
  refused: readonly string[];
}

/** What a build reads: the lists, the installed files, the search the lists came from and whether it was typed. */
export interface BuildSource {
  /** The list's own name in the picture index. */
  scope: string;
  manifest: Manifest;
  lists: readonly BaseList[];
  bases: readonly string[];
  /** Civitai's list and the Civitai base names it was asked for (no list: Civitai is not wired or the family has no name). */
  civitai: { list: BaseList | undefined; bases: readonly string[] };
  search: string | undefined;
  typed: boolean;
  catalog: Awaited<ReturnType<HubListDeps['catalog']['list']>>;
}

/** What the rows of a build are shown with: the filler's knobs, the verdict memo and the Civitai models refused a key. */
export interface BuildKit {
  headerCap: number;
  verdicts: VerdictMemo;
  refused: readonly string[];
}

function optionalDate<K extends 'createdAt' | 'lastModified'>(
  key: K,
  value: string | undefined,
): Partial<Record<K, string>> {
  const stamp = timestampOf(value);
  return stamp === undefined ? {} : ({ [key]: stamp } as Partial<Record<K, string>>);
}

/** `{ download }`: the queue's figure for a repo with a file in the queue, as it states it; else nothing. */
function optionalDownload(
  downloads: HubDownloads | undefined,
  repo: string,
): Pick<HubRepo, 'download'> {
  const download = downloads?.runOf(repo);
  return download === undefined ? {} : { download };
}

/** The fields every list row has, with or without its detail. */
function rowOf(
  listed: HubRepoRaw,
  keySet: KeySet | undefined,
  refused: readonly string[],
): Omit<HubRepo, 'fileCount' | 'installed'> {
  return {
    repo: listed.id,
    author: listed.author,
    name: repoTitle(listed),
    provider: providerOfRepo(listed.id),
    ...baseField(listed),
    likes: listed.likes,
    downloads: listed.downloads,
    ...optionalDate('createdAt', listed.createdAt),
    ...optionalDate('lastModified', listed.lastModified),
    kind: kindOf(listed.pipelineTag),
    nsfw: isNsfw(listed.tags),
    ...(listed.license === undefined ? {} : { license: listed.license }),
    ...licenseClassField(listed.license),
    ...needsKeyField(listed, keySet, refused),
  };
}

/** Whether the repo's card, its cached README (when it has been opened) or its examples name trigger words. */
const namesTriggers = (repo: HubRepoRaw, readme: string | undefined): boolean =>
  deriveHubTriggers({
    instancePrompt: repo.instancePrompt,
    readme,
    widgetPrompts: widgetPrompts(repo),
  }).words.length > 0;

/**
 * The detail a row is built from, with the cache's record of the repo (for its README): a Civitai model's list item is its own detail
 * (files, hashes, pictures and words come with it), a Hugging Face repo's is the cached one while it is current, else none.
 */
async function currentDetail(
  cache: LoraHubCache,
  listed: HubRepoRaw,
  now: number,
): Promise<{ detail: HubRepoRaw | undefined; cached: Cached<CachedRepo> | undefined }> {
  if (providerOfRepo(listed.id) === 'civitai') {
    return { detail: listed, cached: undefined };
  }
  const cached = await cache.repo(listed.id);
  const current =
    cached !== undefined &&
    detailIsCurrent({ detail: cached.data.repo, fetchedAt: cached.at, listed, now });
  return { detail: current ? cached.data.repo : undefined, cached };
}

/** The picture a row shows, registered in the picture index under the list the row belongs to; its key, or `undefined` when the repo has none. */
function thumbKeyOf(
  deps: HubListDeps,
  listed: HubRepoRaw,
  detail: HubRepoRaw,
  scope: string,
): string | undefined {
  const picture =
    detail.sha === undefined
      ? undefined
      : imageCandidates({
          widget: detail.widget,
          siblings: detail.siblings,
          repo: listed.id,
          revision: detail.sha,
        })[0];
  return picture === undefined ? undefined : deps.thumbs.register(picture.url, scope);
}

/**
 * One repo as the list shows it, or `undefined` when it has no file the studio can offer. Without a current detail it is a bare
 * row and `needsFill`; with one it carries files, verdicts and a thumbnail. A Civitai model's list item is its detail (files, hashes,
 * pictures and words come with it) and its file is not read before it is downloaded, so it needs no fill. A repo whose every checked file is for another model is
 * a row too: the «Сумісність» field hides it by default (the studio never narrows a catalog by itself).
 */
async function showRepo(
  deps: HubListDeps,
  listed: HubRepoRaw,
  context: ShowContext,
): Promise<ShownRepo> {
  const { keySet } = deps;
  const { detail, cached } = await currentDetail(deps.cache, listed, context.now);
  if (detail === undefined) {
    return {
      item: {
        ...rowOf(listed, keySet, context.refused),
        fileCount: safetensorsCount(listed.siblings),
        installed: context.view.hasRepo(listed.id),
      },
      needsFill: true,
      triggers: namesTriggers(listed, undefined),
      thumbKey: undefined,
    };
  }
  const headers = await cachedHeaders(deps.cache, loraFilesOf(detail.siblings), {
    manifest: context.manifest,
    repo: listed.id,
    verdicts: context.verdicts,
  });
  const files = hubFilesOf({
    repo: detail,
    manifest: context.manifest,
    headers,
    view: context.view,
    downloads: deps.downloads,
    verdicts: context.verdicts,
  });
  if (files.length === 0) {
    return undefined;
  }
  const thumbKey = thumbKeyOf(deps, listed, detail, context.scope);
  return {
    thumbKey,
    item: {
      ...rowOf(listed, keySet, context.refused),
      ...(thumbKey === undefined ? {} : { thumb: imagePath(thumbKey) }),
      fileCount: files.length,
      files,
      ...optionalDownload(deps.downloads, listed.id),
      installed:
        files.some((file) => file.state.state === 'present') || context.view.hasRepo(listed.id),
    },
    // The filler reads the headers of a repo's first `headerCap` files only; the rest stay unchecked until opened.
    // a gated repo's headers cannot be read before a token is stored: the filler does not try them
    needsFill:
      providerOfRepo(listed.id) !== 'civitai' &&
      (!listed.gated || keySet?.('huggingface') === true) &&
      files.slice(0, context.headerCap).some((file) => file.compatibility === 'unchecked'),
    triggers: namesTriggers(
      listed,
      cached?.data.readme === undefined ? undefined : flattenDoc(cached.data.readme.doc),
    ),
  };
}

/** The list's answer from the rows each repo was shown as: its rows in the lists' order, what filters need of them, and what is left to fill. */
function assemble(
  deps: HubListDeps,
  from: BuildSource,
  repos: BuiltParts['repos'],
  shown: BuiltParts['shown'],
): BuiltList {
  const { bases, civitai, lists, search, typed, catalog } = from;
  const items: HubRepo[] = [];
  const meta = new Map<string, LoraRowMeta>();
  const fill = new Map<string, HubRepoRaw>();
  shown.forEach((one, index) => {
    const entry = repos[index];
    if (one !== undefined && entry !== undefined) {
      items.push(one.item);
      meta.set(entry.repo.id, { base: entry.base, triggers: one.triggers, own: false });
      if (one.needsFill) {
        fill.set(entry.repo.id, entry.repo);
      }
    }
  });
  // only the pictures this build shows stay in the picture index
  deps.thumbs.keep(
    from.scope,
    shown.flatMap((one) => (one?.thumbKey === undefined ? [] : [one.thumbKey])),
  );
  // a file on this PC the hub does not know is a row from the file itself; a typed search lists only what it found
  if (!typed) {
    appendLocalRows(items, meta, catalog);
  }
  return {
    items,
    fetch: mergedFetch(civitai.list === undefined ? lists : [...lists, civitai.list]),
    meta,
    bases: bases.length + civitai.bases.length,
    sources: civitai.list === undefined ? ['huggingface'] : ['huggingface', 'civitai'],
    search,
    fill,
    parts: { from, repos, shown },
  };
}

/** What each row of a build is shown with. */
const contextOf = (deps: HubListDeps, kit: BuildKit, from: BuildSource): ShowContext => ({
  manifest: from.manifest,
  scope: from.scope,
  view: makeInstalledView(from.catalog),
  now: deps.clock.now().getTime(),
  ...kit,
});

/** Every row of the lists shown once; what is missing is handed to the filler by the list call, for the rows it shows. */
export async function buildList(
  deps: HubListDeps,
  kit: BuildKit,
  from: BuildSource,
): Promise<BuiltList> {
  const repos = mergedRepos(from.lists, from.bases, from.civitai);
  const context = contextOf(deps, kit, from);
  await kit.verdicts.ready();
  const shown = await mapLimit(repos, 16, (one) => showRepo(deps, one.repo, context));
  await kit.verdicts.save();
  return assemble(deps, from, repos, shown);
}

/** `kept` with the rows of the `changed` repos shown again, each from its own record and headers; every other row is the one kept. */
export async function patchList(
  deps: HubListDeps,
  kit: BuildKit,
  kept: BuiltList,
  changed: ReadonlySet<string>,
): Promise<BuiltList> {
  const { from, repos, shown } = kept.parts;
  const context = contextOf(deps, kit, from);
  await kit.verdicts.ready();
  const next = await mapLimit(repos, 16, (one, index) =>
    changed.has(one.repo.id) ? showRepo(deps, one.repo, context) : Promise.resolve(shown[index]),
  );
  await kit.verdicts.save();
  return assemble(deps, from, repos, next);
}
