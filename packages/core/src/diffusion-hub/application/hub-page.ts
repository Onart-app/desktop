import { cardImages, flattenDoc, mapLimit, servedDoc } from '../../hub/index.ts';
import { UNKNOWN_LICENSE } from '../../template-catalog/index.ts';
import { modelFiles } from '../domain/hub-repo.ts';
import { hubFileLine } from '../domain/hub-row.ts';
import { judgeRepo, keyOf, PAGE_FILES } from './hub-view.ts';

import type { DiffusionRepoLoader } from './hub-loader.ts';
import type { JudgeDeps } from './hub-view.ts';
import type { DownloadableFile, HubRepoRaw, ThumbIndex } from '../../hub/index.ts';
import type { MemoryBudget } from '../domain/catalog-row.ts';
import type { FamilyContext } from '../../template-catalog/index.ts';
import type {
  DiffusionEntry,
  DiffusionHubFile,
  Doc,
  HubFetchState,
  HubImage,
  LocalRead,
} from '@onart/contracts';

/** The headers a page reads at once. */
const HEADER_CONCURRENCY = 3;

/** One repo's page: its row, the file lines, the card (README, pictures) and how fresh the data is. */
export interface HubPage {
  readonly row: DiffusionEntry;
  readonly files: readonly DiffusionHubFile[];
  readonly doc: Doc;
  readonly readme: string;
  readonly images: HubImage[];
  readonly fetch: HubFetchState;
  /** The licence of the family the chosen file runs on: a finetune inherits it, whatever its own card says. */
  readonly familyLicense?: DiffusionEntry['license'];
}

/** The licence of the entry a file runs on, as a row says a licence; nothing for the generic graph, which has none of its own. */
function familyLicenseOf(
  context: FamilyContext,
  family: string | undefined,
): { familyLicense?: DiffusionEntry['license'] } {
  const license = context.entries.find((entry) => entry.manifest.id === family)?.manifest.license;
  return license === undefined
    ? {}
    : {
        familyLicense: {
          ...(license.name === UNKNOWN_LICENSE ? {} : { name: license.name }),
          commercial: license.commercial,
          ...(license.url === undefined ? {} : { url: license.url }),
        },
      };
}

/**
 * The headers of `files` of a repo, read now (the page's own wait reads its biggest files; an install reads the one file it installs): a
 * file whose read failed is left pending.
 */
export async function readHeaders(
  loader: DiffusionRepoLoader,
  repo: HubRepoRaw,
  revision: string,
  files: readonly DownloadableFile[],
): Promise<ReadonlyMap<string, LocalRead>> {
  const reads = await mapLimit(files, HEADER_CONCURRENCY, async (file) => {
    try {
      const header = await loader.header({
        id: repo.id,
        revision,
        path: file.path,
        sha256: file.sha256,
      });
      return [file.sha256, header] as const;
    } catch {
      return undefined; // the network, the rate limit or a gate stopped this read: the file stays pending and the next page asks again
    }
  });
  return new Map(reads.flatMap((read) => (read === undefined ? [] : [read])));
}

/**
 * Builds a repo's page: the detail and the README of the repo's commit, the headers of its biggest model files (read now, unless the repo waits for
 * a token), each file judged and the row that says it. Without a cached detail and without the network the call fails.
 */
export function makeHubPage(
  deps: JudgeDeps,
  loader: DiffusionRepoLoader,
): (input: { repo: string; budget: MemoryBudget; thumbs: ThumbIndex }) => Promise<HubPage> {
  return async ({ repo: id, budget, thumbs }) => {
    const loaded = await loader.load(id, {});
    const record = await loader.withReadme(id, loaded.record);
    const detail = record.data.repo;
    const revision = detail.sha;
    // a gated repo's files are refused to an anonymous call: its headers are not read before the token is stored
    const reads =
      revision === undefined || keyOf(detail, deps.keySet) !== undefined
        ? new Map<string, LocalRead>()
        : await readHeaders(
            loader,
            detail,
            revision,
            modelFiles(detail, deps.family().minModelBytes).slice(0, PAGE_FILES),
          );
    const { row, view } = judgeRepo(deps, {
      repo: detail,
      detailed: true,
      reads,
      place: 0,
      budget,
    });
    const doc = record.data.readme?.doc ?? [];
    return {
      row,
      files: view.files.map((file) => hubFileLine(file, view.main, budget)),
      doc: servedDoc(doc, thumbs),
      readme: flattenDoc(doc),
      images: revision === undefined ? [] : cardImages({ id, repo: detail, revision, thumbs }),
      fetch: loaded.fetch,
      ...familyLicenseOf(deps.family(), view.main?.judgement?.family),
    };
  };
}
