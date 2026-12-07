import { AppError } from '@onart/contracts';

import { flattenDoc, licenseLinkOf, repoUrl } from '../../hub/index.ts';
import { profileOf } from '../../llm-runtime/index.ts';
import { makeLlmRepoLoader } from './repo-loader.ts';
import { readEnv, readingOf, viewRepo } from './repo-view.ts';

import type { LlmHubFiller } from './hub-filler.ts';
import type { LlmListSource } from './list-source.ts';
import type { LlmHubCache, LlmHubClient, LlmInstalledSource, LlmRepoRaw } from './ports.ts';
import type { LlmRepoLoader } from './repo-loader.ts';
import type { RepoView } from './repo-view.ts';
import type { HubDownloads, KeySet } from '../../hub/index.ts';
import type { Clock, GpuProbe, MemoryProbe } from '../../system/index.ts';
import type { GgufHeader, LlmHubDetail, LlmHubDetailInput } from '@onart/contracts';

/** The card without its pictures: the server joins `images` from the shared image index and gives the `document`'s pictures their paths. */
type LlmHubCard = Omit<LlmHubDetail, 'images'>;

/** Answers `llm.hubDetail` (the card; the server adds the pictures). */
export type LlmHubDetailUseCase = (input: LlmHubDetailInput) => Promise<LlmHubCard>;

/** What `makeLlmHubDetail` needs. */
export interface LlmHubDetailDeps {
  client: LlmHubClient;
  cache: LlmHubCache;
  clock: Clock;
  gpu: GpuProbe;
  memory: MemoryProbe;
  installed: LlmInstalledSource;
  /** The lists, to find the repo the catalog or a recent search showed (memory and cache only, no network). */
  source: Pick<LlmListSource, 'find'>;
  downloads?: HubDownloads;
  /** Whether a source's token is stored: without it a gated repo's page carries `needsKey`. */
  keySet?: KeySet;
  /** The running llama-server's build, to tell a new architecture from one it cannot run. */
  engineBuild?: () => Promise<number | undefined>;
  /** The background filler, which gets the repo when this call left its header unread. */
  filler?: Pick<LlmHubFiller, 'enqueue'>;
  /** The loader to share with the other use cases; one is made when omitted. */
  loader?: LlmRepoLoader;
  retryMs?: number;
}

/**
 * The header of the quant the filler would read, awaited so the fit of every quant is exact. When it cannot be had the
 * repo goes to the filler and the card answers with the estimate's fallback.
 */
async function readHeaderOf(
  deps: Pick<LlmHubDetailDeps, 'filler'>,
  loader: LlmRepoLoader,
  input: { repo: LlmRepoRaw; revision: string; view: RepoView },
): Promise<GgufHeader | undefined> {
  const file = input.view.headerFile;
  if (file === undefined) {
    return undefined;
  }
  const header = await loader
    .header({ id: input.repo.id, revision: input.revision, path: file.path, sha256: file.sha256 })
    .catch(() => undefined);
  if (header === undefined) {
    deps.filler?.enqueue([input.repo], { keep: true });
  }
  return header;
}

/**
 * Builds `llm.hubDetail`. It answers from the cache when it can and fetches the rest: the repo's detail
 * (sizes, hashes, commit), its description once per commit (the base model's README when the card names one) and the
 * header of the quant the filler would read, so the fit of every quant is exact. Pictures join the answer in the
 * server (4.9's shared image index).
 * @throws {AppError} `NOT_FOUND` (neither the catalog nor a recent search listed the repo), `CONFLICT`
 * (`details.reason` `gated` | `offline` | `rate-limited`) when nothing is cached and Hugging Face cannot be reached.
 */
export function makeLlmHubDetail(deps: LlmHubDetailDeps): LlmHubDetailUseCase {
  const loader =
    deps.loader ??
    makeLlmRepoLoader({
      client: deps.client,
      cache: deps.cache,
      clock: deps.clock,
      ...(deps.retryMs === undefined ? {} : { retryMs: deps.retryMs }),
    });

  return async ({ repo: id }) => {
    const listed = await deps.source.find(id);
    if (listed === undefined) {
      throw new AppError('NOT_FOUND', `No GGUF repo ${id} in the list`, { details: { repo: id } });
    }
    const loaded = await loader.load(id, listed);
    const record = await loader.withReadme(id, loaded.record);
    const detail = record.data.repo;
    if (detail.sha === undefined) {
      throw new AppError('INTERNAL', `Hugging Face gave no commit for ${id}`, {
        details: { repo: id },
      });
    }
    const env = await readEnv(deps);
    const first = viewRepo({ listed, detail, env });
    const header = await readHeaderOf(deps, loader, {
      repo: detail,
      revision: detail.sha,
      view: first,
    });
    const view = header === undefined ? first : viewRepo({ listed, detail, header, env });
    const licenseLink = licenseLinkOf(detail.licenseLink);
    return {
      ...view.row,
      revision: detail.sha,
      url: repoUrl(id),
      ...licenseLink,
      readme: flattenDoc(record.data.readme?.doc ?? []),
      document: record.data.readme?.doc ?? [],
      quants: [...view.quants],
      projectors: [...view.projectors],
      profile: profileOf(view.row.architecture).id,
      fetch: loaded.fetch,
      ...readingOf(env),
    };
  };
}
