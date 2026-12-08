import { docOf } from './doc.ts';
import { QWEN, qwenInfo, stubInfo } from './fake-models.ts';
import { hubPage, timeOf } from './hub-page.ts';
import {
  cancelRunning,
  detailAnswer,
  holdGate,
  progressVia,
  queueDownload,
  reject,
} from './hub-studio.ts';
import { facetsOf } from './lora-facets.ts';
import { loraEntry } from './params-studio.ts';
import { fakeSettingsStudio, shareSettings } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { FakeError } from './hub-studio.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type {
  Facet,
  Filters,
  HubDetail,
  HubFacetsInput,
  HubList,
  HubListInput,
  HubFetchState,
  HubFile,
  HubFileState,
  HubRepo,
  LoraDownloadEvent,
  LoraDownloadInput,
  LoraEntry,
  LoraTriggerSource,
  LoraTriggerWordsInput,
  Provider,
} from '@onart/contracts';

/** The moment the fake's data was fetched. */
const FETCHED_AT = '2026-10-18T11:20:00.000Z';
const REVISION = 'a'.repeat(40);
const AT = '2026-10-18T11:30:00.000Z';

/** Bytes of `mib` binary megabytes. */
export const mib = (value: number): number => Math.round(value * 1024 ** 2);

/** One `.safetensors` file of a repo; compatible and missing unless told otherwise. */
const hubFile = (path: string, bytes = mib(295), over: Partial<HubFile> = {}): HubFile => ({
  path,
  bytes,
  sha256: 'b'.repeat(64),
  compatibility: 'compatible',
  state: { state: 'missing' },
  ...over,
});

/** One repo of the list: `owner/name`, one compatible file, a thumbnail, some likes and downloads. */
export function hubRepo(repo: string, over: Partial<HubRepo> = {}): HubRepo {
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
    kind: 'image',
    nsfw: false,
    thumb: `/hub/images/${'c'.repeat(32)}`,
    fileCount: 1,
    files: [hubFile('lora.safetensors')],
    installed: false,
    ...over,
  };
}

/** The full detail of a repo: two pictures, trigger words from the card, a README excerpt. */
export function hubDetail(repo: HubRepo, over: Partial<HubDetail> = {}): HubDetail {
  return {
    ...repo,
    revision: REVISION,
    url: `https://huggingface.co/${repo.repo}`,
    readme: 'Стиль олівцевого ескізу.\nВикористовуйте тригер у промті.',
    document: docOf('Стиль олівцевого ескізу.', 'Використовуйте тригер у промті.'),
    images: [
      {
        thumb: `/hub/images/${'d'.repeat(32)}`,
        original: `https://huggingface.co/${repo.repo}/resolve/${REVISION}/a.png`,
        prompt: 'a pencil fox',
      },
      {
        thumb: `/hub/images/${'e'.repeat(32)}`,
        original: `https://huggingface.co/${repo.repo}/resolve/${REVISION}/b.png`,
      },
    ],
    triggerWords: ['pencil sketch'],
    triggerSource: 'card',
    files: repo.files ?? [hubFile('lora.safetensors')],
    fetch: { state: 'fresh', fetchedAt: FETCHED_AT },
    ...over,
  };
}

/** A studio that also answers the LoRA procedures (`loras.list | recommended | hubList | hubFacets | hubDetail | download | cancelDownload | setTriggerWords | openFolder`). */
export interface LorasStudio extends SettingsStudio {
  /** What `loras.hubList` answers: its freshness, the repos and, when a test sets them, the providers its list draws on. */
  hub: { fetch: HubFetchState; items: HubRepo[]; sources?: Provider[] };
  /** What `loras.hubList` answers to a wide search, by the text. */
  searches: Record<string, HubRepo[]>;
  /** What `loras.hubDetail` answers, by repo. */
  details: Record<string, HubDetail>;
  /** What `loras.list` answers. */
  catalog: LoraEntry[];
  /** The words and source a file falls back to when the user forgets her own, by catalog name. */
  derived: Record<string, { words: string[]; source: LoraTriggerSource }>;
  /** Every `loras.download` input, in order. */
  downloads: LoraDownloadInput[];
  /** Every `loras.cancelDownload` input, in order. */
  cancels: { repo: string; path: string }[];
  /** Every `loras.setTriggerWords` input, in order. */
  wordSets: LoraTriggerWordsInput[];
  /** The input of every `loras.hubList` call, in order. */
  hubCalls: HubListInput[];
  /** What `loras.hubFacets` answers (the counts of the popover); the author and the 18+ counts of the repos by default. */
  facets: Facet[];
  /** The input of every `loras.hubFacets` call, in order. */
  facetCalls: HubFacetsInput[];
  /** How many times each procedure was called. */
  calls: { list: number; hubList: number; hubDetail: number; openFolder: number };
  /** The next `loras.download` is refused with this error (once). */
  refuseDownload: (error: FakeError) => void;
  /** The next `loras.setTriggerWords` is refused with this error (once). */
  refuseWords: (error: FakeError) => void;
  /** Makes `loras.hubList` fail (the studio does not answer) until `false`. */
  failList: (fail: boolean) => void;
  /** `loras.hubDetail` refuses with this error until `null`. */
  failDetail: (error: FakeError | null) => void;
  /** Holds `loras.hubList` unanswered; the returned function lets it answer. */
  holdList: () => () => void;
  /** Holds `loras.download` unanswered; the returned function lets it answer. */
  holdDownload: () => () => void;
  /** Sets a file's state in the list and the detail, and sends the matching `loras.download` event (`run`: the repo's whole download; the file's own when absent). */
  send: (
    repo: string,
    path: string,
    state: LoraDownloadEvent['state'],
    extra?: Partial<Pick<LoraDownloadEvent, 'received' | 'error' | 'run'>>,
  ) => void;
  /** Sends a `downloading` event at `received` bytes. */
  progress: (repo: string, path: string, received: number) => void;
  /** The file arrives: present in the list and the detail, in the catalog, and a `downloaded` event. */
  finish: (repo: string, path: string) => void;
  /** The file fails: missing again, and a `failed` event. */
  fail: (repo: string, path: string, reason: string, message?: string) => void;
  /** Sends a `loras.hub` event for the model. */
  emitHub: (model?: string) => void;
}

interface Inner {
  downloadRefusal: FakeError | null;
  wordsRefusal: FakeError | null;
  listFails: boolean;
  detailError: FakeError | null;
  listGate: Promise<void>;
  downloadGate: Promise<void>;
}

const stem = (path: string): string => (path.split('/').pop() ?? path).replace(/\.[^.]+$/, '');

/** Every `HubFile` of a repo in the list and in its detail. */
function filesOf(studio: LorasStudio, repo: string): HubFile[] {
  return [
    ...(studio.hub.items.find((item) => item.repo === repo)?.files ?? []),
    ...(studio.details[repo]?.files ?? []),
  ];
}

function setState(studio: LorasStudio, repo: string, path: string, state: HubFileState): void {
  for (const file of filesOf(studio, repo)) {
    if (file.path === path) {
      file.state = state;
    }
  }
  const item = studio.hub.items.find((one) => one.repo === repo);
  if (item !== undefined) {
    item.installed = (item.files ?? []).some((file) => file.state.state === 'present');
  }
}

/** The words and source an entry has after the user's list: hers win, an empty list brings the derived ones back. */
function wordsAfter(
  back: { words: string[]; source: LoraTriggerSource } | undefined,
  own: string[],
): Pick<LoraEntry, 'triggerWords' | 'triggerSource'> {
  return own.length > 0
    ? { triggerWords: own, triggerSource: 'user' }
    : { triggerWords: back?.words ?? [], triggerSource: back?.source ?? null };
}

/** The catalog's procedures: the list, the user's trigger words and the drop folder. */
function catalogProcedures(studio: LorasStudio, inner: Inner): Record<string, unknown> {
  const list = () => {
    studio.calls.list += 1;
    return Promise.resolve(structuredClone(studio.catalog));
  };
  const setTriggerWords = (input: LoraTriggerWordsInput) => {
    studio.wordSets.push(structuredClone(input));
    if (inner.wordsRefusal !== null) {
      const refusal = inner.wordsRefusal;
      inner.wordsRefusal = null;
      return reject(refusal);
    }
    const entry = studio.catalog.find((one) => one.name === input.name);
    if (entry !== undefined) {
      Object.assign(entry, wordsAfter(studio.derived[entry.name], input.triggerWords));
    }
    return Promise.resolve({ name: input.name, triggerWords: entry?.triggerWords ?? [] });
  };
  const openFolder = () => {
    studio.calls.openFolder += 1;
    return Promise.resolve({ path: { win: 'F:\\loras', wsl: '/mnt/f/loras' } });
  };
  // every LoRA states nothing: a test of the recommended profile lays its own answer over this one
  const recommended = ({ name }: { name: string }) =>
    Promise.resolve({ name, triggerWords: [], triggerSource: null });
  return { list, recommended, setTriggerWords, openFolder };
}

/**
 * What the studio answers to a `loras.hubList` page: the repos the 18+ select leaves (and, with `installed`, only those with a file on
 * this PC), put by downloads, likes, creation or last change, the biggest first. The other fields are not applied: a test that needs them uses core's list.
 * A file the hub does not know is a row of the fixtures with `local` (core builds it from the catalog).
 */
function hubRows(
  source: readonly HubRepo[],
  { sort = 'popular', filters, installed = false, ...rest }: Partial<HubListInput>,
): Pick<HubList, 'items' | 'total' | 'next' | 'hidden'> {
  const adult = (filters as Filters | undefined)?.adult ?? 'show';
  const key = {
    popular: (repo: HubRepo) => repo.downloads,
    liked: (repo: HubRepo) => repo.likes,
    new: (repo: HubRepo) => timeOf(repo.createdAt),
    updated: (repo: HubRepo) => timeOf(repo.lastModified),
  }[sort];
  return hubPage(source, rest, {
    keep: (repo) =>
      (adult === 'show' || repo.nsfw === (adult === 'only')) && (!installed || repo.installed),
    order: (a, b) => key(b) - key(a),
  });
}

/** The Hugging Face procedures: the list, the detail, one file's download and its cancel. */
function hubProcedures(studio: LorasStudio, inner: Inner): Record<string, unknown> {
  const fileOf = (repo: string, path: string): HubFile | undefined =>
    filesOf(studio, repo).find((file) => file.path === path);
  const hubList = (input: HubListInput) => {
    studio.calls.hubList += 1;
    studio.hubCalls.push(structuredClone(input));
    return inner.listGate.then(() =>
      inner.listFails
        ? Promise.reject(new Error('studio unreachable'))
        : structuredClone({
            fetch: studio.hub.fetch,
            ...(studio.hub.sources === undefined ? {} : { sources: studio.hub.sources }),
            ...hubRows(
              input.search === undefined ? studio.hub.items : (studio.searches[input.search] ?? []),
              input,
            ),
          }),
    );
  };
  const hubFacets = (input: HubFacetsInput) => {
    studio.facetCalls.push(structuredClone(input));
    return Promise.resolve(structuredClone(studio.facets));
  };
  const hubDetail = ({ repo }: { repo: string }) => {
    studio.calls.hubDetail += 1;
    return detailAnswer(studio.details, repo, inner.detailError);
  };
  const download = (input: LoraDownloadInput) => {
    studio.downloads.push(structuredClone(input));
    return inner.downloadGate.then(() => {
      if (inner.downloadRefusal !== null) {
        const refusal = inner.downloadRefusal;
        inner.downloadRefusal = null;
        return reject(refusal);
      }
      return queueDownload(fileOf(input.repo, input.path), () => {
        studio.send(input.repo, input.path, 'queued');
      }).then((file) => ({ file }));
    });
  };
  const cancelDownload = (input: { repo: string; path: string }) => {
    studio.cancels.push(structuredClone(input));
    return cancelRunning(fileOf(input.repo, input.path)?.state.state, () => {
      studio.send(input.repo, input.path, 'cancelled');
    });
  };
  return { hubList, hubFacets, hubDetail, download, cancelDownload };
}

/** The test's switches over what the procedures answer. */
function controls(inner: Inner) {
  return {
    refuseDownload: (error: FakeError) => {
      inner.downloadRefusal = error;
    },
    refuseWords: (error: FakeError) => {
      inner.wordsRefusal = error;
    },
    failList: (fail: boolean) => {
      inner.listFails = fail;
    },
    failDetail: (error: FakeError | null) => {
      inner.detailError = error;
    },
    holdList: () =>
      holdGate((gate) => {
        inner.listGate = gate;
      }),
    holdDownload: () =>
      holdGate((gate) => {
        inner.downloadGate = gate;
      }),
  };
}

/** The test's hands on the event stream: a file's progress, its arrival, its failure, a refilled list. */
function drivers(studioOf: () => LorasStudio, feed: LorasStudio['gallery']['studio']) {
  let eventId = 900;
  const nameOf = (repo: string, path: string): string => `hf\\${repo}\\${stem(path)}.safetensors`;
  const send: LorasStudio['send'] = (repo, path, state, { received = 0, error, run } = {}) => {
    const file = filesOf(studioOf(), repo).find((one) => one.path === path);
    const total = file?.bytes ?? 1;
    const percent = Math.floor((received / total) * 100);
    if (state === 'queued') {
      setState(studioOf(), repo, path, { state: 'queued' });
    } else if (state === 'downloading') {
      setState(studioOf(), repo, path, { state: 'downloading', received, total, percent });
    } else if (state !== 'downloaded') {
      setState(studioOf(), repo, path, { state: 'missing' });
    }
    eventId += 1;
    const data: LoraDownloadEvent = {
      repo,
      path,
      name: nameOf(repo, path),
      state,
      received,
      total,
      percent,
      ...(error === undefined ? {} : { error }),
      run: run ?? { received, total, percent },
    };
    feed.emit({ id: eventId, type: 'loras.download', at: AT, data });
  };
  return {
    send,
    progress: progressVia(send),
    finish: (repo: string, path: string) => {
      const name = nameOf(repo, path);
      setState(studioOf(), repo, path, { state: 'present', name });
      const bytes = filesOf(studioOf(), repo).find((one) => one.path === path)?.bytes ?? 1;
      studioOf().catalog.push(
        loraEntry(name, {
          label: stem(path),
          sizeBytes: bytes,
          origin: { repo, revision: REVISION, path, url: `https://huggingface.co/${repo}` },
        }),
      );
      send(repo, path, 'downloaded', { received: bytes });
    },
    fail: (repo: string, path: string, reason: string, message = `raw ${reason} message`) => {
      send(repo, path, 'failed', { error: { reason, message } });
    },
    emitHub: (model = QWEN) => {
      eventId += 1;
      feed.emit({ id: eventId, type: 'loras.hub', at: AT, data: { model } });
    },
  };
}

/**
 * `fakeSettingsStudio` plus the LoRA procedures, for tests of the «LoRA» section. `models.list` answers Qwen-Image 2.1 with a hub
 * and the stub model (LoRAs, no hub). `loras.download` queues a missing file (a `queued` event; `refuseDownload` makes it refuse), the
 * test drives the rest with `progress`, `finish` and `fail`; `cancelDownload` drops a queued or running file (a `cancelled` event);
 * `setTriggerWords` follows the studio (the user's words win, an empty list brings the derived ones back with their source).
 */
export function fakeLorasStudio(
  items: HubRepo[] = [],
  { hub = true }: { hub?: boolean } = {},
): LorasStudio {
  const base = fakeSettingsStudio();
  base.gallery.models = [
    hub ? { ...qwenInfo(), supports: { ...qwenInfo().supports, loraHub: true } } : qwenInfo(),
    stubInfo(),
  ];
  const feed = base.gallery.studio;
  const inner: Inner = {
    downloadRefusal: null,
    wordsRefusal: null,
    listFails: false,
    detailError: null,
    listGate: Promise.resolve(),
    downloadGate: Promise.resolve(),
  };
  const studio: LorasStudio = {
    ...base,
    hub: { fetch: { state: 'fresh', fetchedAt: FETCHED_AT }, items },
    searches: {},
    details: {},
    catalog: [],
    derived: {},
    downloads: [],
    cancels: [],
    wordSets: [],
    hubCalls: [],
    facets: facetsOf(items),
    facetCalls: [],
    calls: { list: 0, hubList: 0, hubDetail: 0, openFolder: 0 },
    ...controls(inner),
    // the drivers read the studio they are part of, when a test calls them
    ...drivers(() => studio, feed),
  };
  shareSettings(studio, base);
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  feed.client = {
    ...client,
    loras: {
      ...client.loras,
      ...catalogProcedures(studio, inner),
      ...hubProcedures(studio, inner),
    },
  } as unknown as StudioClient;
  return studio;
}

/** Three repos of the demo studio: popular but old, new and liked and marked 18+, and an edit one with two files. */
export const PENCIL = 'acme/pencil-sketch';
const INK = 'zed/ink-wash';
const POSTER = 'acme/poster-edit';

/** A studio with the three demo repos and a detail for each. */
export function demoStudio(): LorasStudio {
  const studio = fakeLorasStudio([
    hubRepo(PENCIL, { likes: 120, downloads: 4100 }),
    hubRepo(INK, {
      likes: 900,
      downloads: 80,
      createdAt: '2026-10-10T10:00:00.000Z',
      nsfw: true,
      thumb: undefined,
    }),
    hubRepo(POSTER, {
      kind: 'edit',
      likes: 5,
      downloads: 90_000,
      fileCount: 2,
      files: [hubFile('a.safetensors'), hubFile('b.safetensors', mib(120))],
    }),
  ]);
  for (const item of studio.hub.items) {
    studio.details[item.repo] = hubDetail(item);
  }
  return studio;
}
