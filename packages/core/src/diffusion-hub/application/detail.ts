import { AppError, applyModelParams, recommendedParams } from '@onart/contracts';

import {
  cardImages,
  failureOf,
  fetchStateOf,
  flattenDoc,
  makeHubRepoDetails,
  plainDoc,
  readmeAtCommit,
  servedDoc,
} from '../../hub/index.ts';
import { isCatalogManifest } from '../domain/catalog-row.ts';
import { makeHubDetail } from './hub-detail.ts';
import { makeDiffusionRows, readingOf } from './rows.ts';

import type { DiffusionRowsDeps, RowsSource } from './rows.ts';
import type {
  HubCache,
  HubRepoClient,
  HubRepoDetails,
  HubRepoRaw,
  ThumbIndex,
} from '../../hub/index.ts';
import type { Clock } from '../../system/index.ts';
import type {
  DiffusionDetail,
  DiffusionDetailInput,
  Doc,
  HubFetchState,
  HubImage,
  ModelId,
  ModelParams,
} from '@onart/contracts';

/** Answers `models.detail`. */
export type DiffusionDetailUseCase = (input: DiffusionDetailInput) => Promise<DiffusionDetail>;

/** What `makeDiffusionDetail` needs beyond the rows. */
export interface DiffusionDetailDeps extends DiffusionRowsDeps {
  /** The Hugging Face side: the card repo and its README (the ONE client of the studio). */
  client: Pick<HubRepoClient, 'repo' | 'readme'>;
  /** The JSON cache of repos: a card is cached by its commit. */
  cache: Pick<HubCache, 'repo' | 'putRepo'>;
  /** The picture index every hub shares: each card picture is registered and served as `/hub/images/<key>`. */
  thumbs: ThumbIndex;
  clock: Clock;
  /** The user's departures from the recommended parameters (`models.params`), read at each call. */
  params: () => Readonly<Partial<Record<ModelId, ModelParams>>>;
  /** Aborts the requests of a stopping studio. */
  signal?: AbortSignal;
  /** The retry time a failure that names none is given; a minute by default. */
  retryMs?: number;
  /** The repo loader to share with the other hubs; one is made when omitted. */
  loader?: HubRepoDetails<HubRepoRaw>;
}

/** What the card repo adds to the row: its README as text and as a document, its pictures and how fresh they are. */
interface CardData {
  readonly readme: string;
  readonly document: Doc;
  readonly images: HubImage[];
  readonly fetch: HubFetchState;
}

/** The card of a model with no repo to fetch: no README, no pictures, nothing to refresh. */
const noCard = (): CardData => ({
  readme: '',
  document: [],
  images: [],
  fetch: fetchStateOf(undefined),
});

/**
 * Builds `models.detail`: the row, the catalog's description, the card repo's README (once per commit) and
 * pictures (`imageCandidates` → the picture index → `/hub/images/<key>`), and the model's parameters at three levels. The card is
 * cached by commit; with the network down it answers the row alone (its committed `thumb` is the only picture) with the failure in
 * `fetch`; a model without a `catalog.card` has none to fetch.
 * @throws {AppError} `NOT_FOUND` for a model that is not a row of the catalog.
 */
export function makeDiffusionDetail(
  deps: DiffusionDetailDeps,
  build: RowsSource = makeDiffusionRows(deps),
): DiffusionDetailUseCase {
  const { client, cache, clock, thumbs } = deps;
  const retryMs = deps.retryMs ?? 60_000;
  const loader =
    deps.loader ??
    makeHubRepoDetails({
      client,
      cache,
      clock,
      retryMs,
      description: readmeAtCommit,
      ...(deps.signal === undefined ? {} : { signal: deps.signal }),
    });

  /** The card repo's data, or the failure that left it out. */
  const cardOf = async (card: string): Promise<CardData> => {
    try {
      const loaded = await loader.load(card, {});
      const record = await loader.withReadme(card, loaded.record);
      const revision = record.data.repo.sha;
      const doc = record.data.readme?.doc ?? [];
      return {
        readme: flattenDoc(doc),
        document: servedDoc(doc, thumbs),
        images:
          revision === undefined
            ? []
            : cardImages({ id: card, repo: record.data.repo, revision, thumbs }),
        fetch: loaded.fetch,
      };
    } catch (error) {
      if (!(error instanceof AppError)) {
        throw error;
      }
      return {
        ...noCard(),
        fetch: fetchStateOf(undefined, failureOf(error, clock.now().getTime(), retryMs)),
      };
    }
  };

  const hubPage = makeHubDetail(deps);

  return async ({ id, repo }) => {
    const manifest = deps.manifests().find((candidate) => candidate.id === id);
    // a repo whose checkpoint is installed is that model: its page is the model's, the repo's page stands only while it is not
    if (repo !== undefined && manifest === undefined) {
      return hubPage(id, repo);
    }
    const { rows, budget } = await build();
    const entry = rows.find((row) => row.id === id);
    if (manifest === undefined && entry?.local !== undefined) {
      // a model file of his own that cannot run: its page says why, and offers the choice of a family; it has no card and no parameters
      return {
        ...entry,
        description: entry.unbuilt ?? entry.label,
        ...noCard(),
        ...readingOf(budget),
        recommended: {},
        overrides: {},
        effective: {},
      };
    }
    if (manifest === undefined || !isCatalogManifest(manifest) || entry === undefined) {
      throw new AppError('NOT_FOUND', `${id} is not in the catalog`, { details: { id } });
    }
    const overrides = deps.params()[id] ?? {};
    const card =
      manifest.catalog.card === undefined ? noCard() : await cardOf(manifest.catalog.card);
    return {
      ...entry,
      description: manifest.catalog.description,
      ...card,
      ...readingOf(budget),
      document: [...plainDoc(manifest.catalog.description), ...card.document],
      recommended: recommendedParams(manifest),
      overrides,
      effective: recommendedParams(applyModelParams(manifest, overrides)),
    };
  };
}
