import { localHubRow } from '@onart/contracts';

import { docOf } from './doc.ts';
import { hubPage, timeOf } from './hub-page.ts';

import type {
  LlmDownloadEvent,
  LlmHubDetail,
  LlmHubFile,
  LlmHubList,
  LlmHubListInput,
  LlmHubRepo,
  LlmHubSort,
  LlmInstalled,
  LlmModelOverrides,
  LlmParams,
  LlmServerStatus,
} from '@onart/contracts';

/** The moment the fake's data was fetched. */
const FETCHED_AT = '2026-10-19T11:20:00.000Z';
const REVISION = 'a'.repeat(40);

/** Bytes of `mib` binary megabytes. */
export const mib = (value: number): number => Math.round(value * 1024 ** 2);

/** The Qwen family's recommended values: 8k, 0.7 / 0.8 / 20 / 0 / 1.0. */
export const qwenParams = (over: Partial<LlmParams> = {}): LlmParams => ({
  context: 8192,
  temperature: 0.7,
  topP: 0.8,
  topK: 20,
  minP: 0,
  presencePenalty: 1,
  ...over,
});

/** The id of the hand-placed Qwen the user has today. */
export const QWEN_ID = 'Qwen3.5-4B-Q6_K.gguf';
/** The id of a quant downloaded from Hugging Face. */
export const GEMMA_ID = 'hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q4_K_M.gguf';

/** One model on this PC: the hand-placed Qwen3.5-4B Q6_K with its projector, fitting the GPU. */
export function llmModel(id = QWEN_ID, over: Partial<LlmInstalled> = {}): LlmInstalled {
  return {
    id,
    name: 'Qwen3.5-4B',
    quant: 'Q6_K',
    bytes: mib(3300),
    projector: { name: 'mmproj-F16.gguf', bytes: mib(640) },
    vision: true,
    architecture: 'qwen35',
    contextMax: 262_144,
    profile: 'qwen35',
    recommended: qwenParams(),
    overrides: {},
    effective: qwenParams(),
    needMb: 4500,
    fit: 'full',
    contexts: [4096, 8192, 16_384, 32_768, 65_536, 131_072, 262_144],
    readOnly: false,
    ...over,
  };
}

/** The Gemma 4 E4B quant Hugging Face gave: with an origin, the family's own values. */
export function gemmaModel(over: Partial<LlmInstalled> = {}): LlmInstalled {
  const params = qwenParams({ temperature: 1, topP: 0.95, topK: 64, presencePenalty: 0 });
  return llmModel(GEMMA_ID, {
    name: 'Gemma 4 E4B',
    quant: 'Q4_K_M',
    bytes: mib(4700),
    architecture: 'gemma4',
    profile: 'gemma4',
    recommended: params,
    effective: params,
    needMb: 6000,
    origin: {
      repo: 'unsloth/gemma-4-E4B-it-GGUF',
      revision: REVISION,
      url: 'https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF',
    },
    ...over,
  });
}

/** A model the studio downloaded from `repo`: the name and the quant of the file, and the repo as its origin (so it is no file of his own). */
export const downloadedModel = (id: string, repo: string, name: string, file: LlmHubFile) =>
  llmModel(id, {
    name,
    quant: file.label,
    bytes: file.bytes,
    origin: { repo, revision: REVISION, url: `https://huggingface.co/${repo}` },
  });

/** One `.gguf` file of a repo: a quant (`role` `model`) that is missing and fits the GPU unless told otherwise. */
export function llmFile(path: string, over: Partial<LlmHubFile> = {}): LlmHubFile {
  return {
    path,
    label: path.replace(/^.*-/, '').replace(/\.gguf$/, ''),
    role: 'model',
    bytes: mib(3300),
    sha256: 'b'.repeat(64),
    fit: 'full',
    needMb: 4500,
    state: { state: 'missing' },
    ...over,
  };
}

/** One repo of the catalog: curated, trusted, with a recommended quant that fits, vision and a 256k context. */
export function llmRepo(repo: string, over: Partial<LlmHubRepo> = {}): LlmHubRepo {
  const [author = 'owner', name = repo] = repo.split('/');
  return {
    repo,
    author,
    name,
    provider: 'huggingface',
    likes: 120,
    downloads: 4100,
    createdAt: '2026-09-01T10:00:00.000Z',
    lastModified: '2026-10-03T10:00:00.000Z',
    license: 'apache-2.0',
    licenseClass: 'yes',
    trusted: true,
    architecture: 'qwen35',
    params: '4B',
    contextMax: 262_144,
    vision: true,
    quantCount: 2,
    recommended: llmFile(`${name}-Q6_K.gguf`, { recommended: true }),
    fit: 'full',
    installed: false,
    ...over,
  };
}

/** The full card of a repo: two quants, one projector, two pictures, a README excerpt. */
export function llmDetail(repo: LlmHubRepo, over: Partial<LlmHubDetail> = {}): LlmHubDetail {
  const recommended = repo.recommended ?? llmFile(`${repo.name}-Q6_K.gguf`, { recommended: true });
  return {
    ...repo,
    revision: REVISION,
    url: `https://huggingface.co/${repo.repo}`,
    licenseLink: 'https://www.apache.org/licenses/LICENSE-2.0',
    readme: 'Невелика мультимодальна модель.\nПідходить для промтів.',
    document: docOf('Невелика мультимодальна модель.', 'Підходить для промтів.'),
    images: [
      {
        thumb: `/hub/images/${'d'.repeat(32)}`,
        original: `https://huggingface.co/${repo.repo}/resolve/${REVISION}/a.png`,
        prompt: 'a chart',
      },
      {
        thumb: `/hub/images/${'e'.repeat(32)}`,
        original: `https://huggingface.co/${repo.repo}/resolve/${REVISION}/b.png`,
      },
    ],
    quants: [
      recommended,
      llmFile(`${repo.name}-Q4_K_M.gguf`, { bytes: mib(2500), needMb: 3400, label: 'Q4_K_M' }),
    ],
    projectors: [
      llmFile('mmproj-F16.gguf', {
        role: 'projector',
        label: 'F16',
        bytes: mib(640),
        recommended: true,
      }),
    ],
    profile: 'qwen35',
    gpu: { totalMb: 12_288 },
    ramMb: 65_536,
    fetch: { state: 'fresh', fetchedAt: FETCHED_AT },
    ...over,
  };
}

/** The server as the studio reports it with the Qwen picked: it sleeps until the next call. */
export const stoppedServer = (over: Partial<LlmServerStatus> = {}): LlmServerStatus => ({
  source: 'studio',
  state: 'stopped',
  model: QWEN_ID,
  device: 'gpu',
  since: '2026-10-19T10:00:00.000Z',
  ...over,
});

/** The catalog's answers, kept by the fake studio and changed by the test. */
export interface LlmCatalogState {
  /** What `llm.installed` answers. */
  installed: LlmInstalled[];
  /** The folder new downloads go to; absent: no writable model root. */
  folder: string | undefined;
  /** What `llm.server` and `llm.restart` answer. */
  server: LlmServerStatus;
  /** What `llm.hubList` answers without a search. */
  hub: {
    fetch: LlmHubList['fetch'];
    gpu: LlmHubList['gpu'];
    ramMb: LlmHubList['ramMb'];
    items: LlmHubRepo[];
  };
  /** What `llm.hubList` answers to a wide search, by the text. */
  searches: Record<string, LlmHubRepo[]>;
  /** What `llm.hubDetail` answers, by repo. */
  details: Record<string, LlmHubDetail>;
}

/** A catalog state with no model and an empty catalog. */
export function emptyCatalog(): LlmCatalogState {
  return {
    installed: [],
    folder: 'E:\\MyStudio\\data\\models\\llm',
    server: stoppedServer({ state: 'no-model' }),
    hub: {
      fetch: { state: 'fresh', fetchedAt: FETCHED_AT },
      gpu: { totalMb: 12_288 },
      ramMb: 65_536,
      items: [],
    },
    searches: {},
    details: {},
  };
}

/** The repo's file of `path` in the list and in its card, everywhere it appears. */
export function filesOf(catalog: LlmCatalogState, repo: string, path: string): LlmHubFile[] {
  const item = catalog.hub.items.find((one) => one.repo === repo);
  const detail = catalog.details[repo];
  return [item?.recommended, ...(detail?.quants ?? []), ...(detail?.projectors ?? [])].filter(
    (file): file is LlmHubFile => file?.path === path,
  );
}

/** What a `llm.download` event of `state` carries for a file of `bytes`. */
export function downloadEvent(
  repo: string,
  file: LlmHubFile,
  state: LlmDownloadEvent['state'],
  {
    received = 0,
    error,
    run,
  }: { received?: number; error?: LlmDownloadEvent['error']; run?: LlmDownloadEvent['run'] } = {},
): LlmDownloadEvent {
  const percent = Math.floor((received / file.bytes) * 100);
  return {
    repo,
    path: file.path,
    name: `hf\\${repo}\\${file.path}`,
    role: file.role,
    state,
    received,
    total: file.bytes,
    percent,
    ...(error === undefined ? {} : { error }),
    // the repo's whole download is this one file unless the test says more
    run: run ?? { received, total: file.bytes, percent },
  };
}

/** `overrides` after a patch of one model: the keys named are set, one that equals the recommended value is dropped (the studio's rule). */
export function mergeOverrides(
  model: LlmInstalled,
  patch: LlmModelOverrides | null,
): Pick<LlmInstalled, 'overrides' | 'effective'> {
  const merged: Record<string, unknown> = patch === null ? {} : { ...model.overrides, ...patch };
  const recommended: Record<string, unknown> = { ...model.recommended };
  const overrides = Object.fromEntries(
    Object.entries(merged).filter(([key, value]) => recommended[key] !== value),
  ) as LlmModelOverrides;
  return { overrides, effective: Object.assign({}, model.recommended, overrides) };
}

/** The repos of the demo catalog and the files of the first one. */
export const QWEN_REPO = 'unsloth/Qwen3.5-4B-GGUF';
export const GEMMA_REPO = 'unsloth/gemma-4-E4B-it-GGUF';
const HUGE_REPO = 'bartowski/Big-70B-GGUF';
const STRANGER_REPO = 'someone/abliterated-8B-GGUF';
export const QWEN_QUANT = 'Qwen3.5-4B-GGUF-Q6_K.gguf';
export const QWEN_Q4 = 'Qwen3.5-4B-GGUF-Q4_K_M.gguf';

/** The demo catalog: two curated repos (Qwen first), a popular one that does not fit and a stranger. */
export function demoCatalog(): LlmHubRepo[] {
  return [
    llmRepo(GEMMA_REPO, {
      curated: { order: 1 },
      downloads: 900,
      likes: 7,
      name: 'gemma-4-E4B-it-GGUF',
      createdAt: '2026-10-01T10:00:00.000Z',
    }),
    llmRepo(QWEN_REPO, {
      curated: { order: 0 },
      name: 'Qwen3.5-4B-GGUF',
      createdAt: '2026-08-01T10:00:00.000Z',
    }),
    llmRepo(HUGE_REPO, {
      downloads: 500_000,
      likes: 5000,
      params: '70B',
      fit: 'none',
      recommended: undefined,
      name: 'Big-70B-GGUF',
    }),
    llmRepo(STRANGER_REPO, {
      trusted: false,
      downloads: 30,
      likes: 0,
      vision: false,
      name: 'abliterated-8B-GGUF',
      createdAt: '2026-10-15T10:00:00.000Z',
    }),
  ];
}

/** The row core lists for a file of his own: the model on this PC that no repo's `here` claims, keyed `local/<id>` the way core keys it. */
function localRow(model: LlmInstalled): LlmHubRepo {
  return localHubRow(model, `local/${model.id.replaceAll(/[^\w.-]/g, '_')}`, 'local');
}

/** His own files, as the studio lists them: the hand-placed models no repo claims, in the order of name, then the biggest size first. */
function ownRows(catalog: LlmCatalogState): LlmHubRepo[] {
  const claimed = new Set(catalog.hub.items.flatMap((item) => item.here ?? []));
  const total = (model: LlmInstalled): number => model.bytes + (model.projector?.bytes ?? 0);
  return catalog.installed
    .filter((model) => model.origin === undefined && !claimed.has(model.id))
    .toSorted((a, b) => a.name.localeCompare(b.name) || total(b) - total(a))
    .map(localRow);
}

/**
 * What the studio answers to an `llm.hubList` page for `source`: `recommended` puts the shortlist first in its order, then by
 * downloads; `popular`, `liked`, `new` the biggest first; the memory filter `supported` leaves out what fits nowhere. His own
 * files (`local` rows) stand after every repo whatever the sort, in the order they came in.
 */
function hubRows(
  source: readonly LlmHubRepo[],
  { sort = 'recommended', filters, installed = false, ...rest }: Partial<LlmHubListInput>,
): Pick<LlmHubList, 'items' | 'total' | 'next' | 'hidden'> {
  const byKey: Record<Exclude<LlmHubSort, 'recommended'>, (repo: LlmHubRepo) => number> = {
    popular: (repo) => repo.downloads,
    liked: (repo) => repo.likes,
    new: (repo) => timeOf(repo.createdAt),
  };
  const byRepos: (a: LlmHubRepo, b: LlmHubRepo) => number =
    sort === 'recommended'
      ? (a, b) =>
          (a.curated?.order ?? Number.POSITIVE_INFINITY) -
            (b.curated?.order ?? Number.POSITIVE_INFINITY) || b.downloads - a.downloads
      : (a, b) => byKey[sort](b) - byKey[sort](a);
  return hubPage(source, rest, {
    // «Підтримуються» (the memory field's default) leaves out what fits nowhere; «Лише встановлені» keeps the rows with a file on this PC
    keep: (repo) =>
      ((filters as Record<string, unknown> | undefined)?.memory === 'all' || repo.fit !== 'none') &&
      (!installed || repo.installed),
    // his own files stand after every repo, whatever the sort
    order: (a, b) =>
      Number(a.local !== undefined) - Number(b.local !== undefined) ||
      (a.local === undefined ? byRepos(a, b) : 0),
  });
}

/** The whole answer of `llm.hubList` for `input` from the catalog's fields: the page of the catalog or of the wide search `input.search` names, with the freshness and the GPU. */
export function hubAnswer(catalog: LlmCatalogState, input: Partial<LlmHubListInput>): LlmHubList {
  const { search } = input;
  // a wide search lists what Hugging Face found for the text; the files of his own come only with the studio's own catalog
  const source =
    search === undefined
      ? [...catalog.hub.items, ...ownRows(catalog)]
      : (catalog.searches[search] ?? []);
  return structuredClone({
    fetch: catalog.hub.fetch,
    gpu: catalog.hub.gpu,
    ramMb: catalog.hub.ramMb,
    ...hubRows(source, input),
  });
}

/** `count` plain repos `bulk/model-000-GGUF`… for a list longer than a page: downloads fall with the number, so the default order is the number's. */
export function bulkCatalog(count: number): LlmHubRepo[] {
  return Array.from({ length: count }, (_, at) => {
    const id = `bulk/model-${String(at).padStart(3, '0')}-GGUF`;
    return llmRepo(id, {
      name: `model-${String(at).padStart(3, '0')}-GGUF`,
      downloads: 10_000 - at,
    });
  });
}
