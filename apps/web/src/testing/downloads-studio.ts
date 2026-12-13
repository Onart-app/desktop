import { downloadFileKey } from '@onart/contracts';

import { makeQueueScene } from './queue-scene.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { FakeStudio } from './fake-studio.ts';
import type {
  ActDownloadKind,
  ActiveDownload,
  DownloadFileRef,
  EndedDownloads,
  ModelCancelInput,
  ModelDownloadEvent,
} from '@onart/contracts';

/** The catalogs whose downloads ride the one chain. */
type DownloadCatalog = 'models' | 'loras' | 'llm' | 'helpers' | ActDownloadKind;

/** The handles a test of the top bar's downloads has on its studio. */
interface DownloadsHandles {
  /** What `models.downloads` answers next. */
  files: ActiveDownload[];
  /** Every call of a `cancelDownload`, in order: its catalog and input. */
  cancels: { catalog: DownloadCatalog; input: unknown }[];
  /** Every call of a `download` (a stop's «Скасувати» queues the files again), in order: its catalog and input. */
  queued: { catalog: DownloadCatalog; input: unknown }[];
  /** What `models.endedDownloads` answers next: the kept failures and the leftover `.part` files. */
  ended: EndedDownloads;
  /** Every `models.dismissFailed` and `models.deleteLeftover` input, in order; each takes the file out of `ended`. */
  removed: { call: 'dismissFailed' | 'deleteLeftover'; input: DownloadFileRef }[];
  /** Sends the download event of `file` in the state `state` (the progress fields come from the file) to the SPA. */
  send: (
    file: ActiveDownload,
    state: ModelDownloadEvent['state'],
    run?: ModelDownloadEvent['run'],
  ) => void;
}

/** `ActiveDownload` of the «Моделі зображень» catalog with sensible defaults. */
export function modelFile(extra: Partial<Extract<ActiveDownload, { catalog: 'models' }>> = {}) {
  const file = {
    catalog: 'models',
    target: 'qwen-image-2.1',
    role: 'diffusion',
    name: 'qwen_image_bf16.safetensors',
    state: 'queued',
    received: 0,
    total: 1000,
    percent: 0,
    ...extra,
  } as const;
  // the model's whole download is this one file unless the test says more (`run`)
  return {
    run: { received: file.received, total: file.total, percent: file.percent },
    ...file,
  } satisfies ActiveDownload;
}

/** `ActiveDownload` of a Hugging Face catalog (`loras` or `llm`) with sensible defaults. */
export function hubFile(
  catalog: 'loras' | 'llm',
  extra: Partial<Extract<ActiveDownload, { catalog: 'loras' | 'llm' }>> = {},
) {
  const file = {
    catalog,
    repo: 'acme/ink',
    path: 'ink.safetensors',
    name: 'hf\\acme\\ink\\ink.safetensors',
    state: 'queued',
    received: 0,
    total: 1000,
    percent: 0,
    ...extra,
  } as const;
  // the repo's whole download is this one file unless the test says more (`run`)
  return {
    run: { received: file.received, total: file.total, percent: file.percent },
    ...file,
  } satisfies ActiveDownload;
}

/** `ActiveDownload` of the helper-model catalog with sensible defaults. */
export function helperFile(extra: Partial<Extract<ActiveDownload, { catalog: 'helpers' }>> = {}) {
  const file = {
    catalog: 'helpers',
    id: 'upscaler:4x_foolhardy_Remacri.pth',
    name: '4x_foolhardy_Remacri.pth',
    state: 'queued',
    received: 0,
    total: 1000,
    percent: 0,
    ...extra,
  } as const;
  return {
    run: { received: file.received, total: file.total, percent: file.percent },
    ...file,
  } satisfies ActiveDownload;
}

/** `ActiveDownload` of an act's file (`update`, `engine`, `llama`) with sensible defaults: the new version's installer. */
export function actFile(
  extra: Partial<Extract<ActiveDownload, { catalog: ActDownloadKind }>> = {},
) {
  const file = {
    catalog: 'update',
    sha256: 'a'.repeat(64),
    label: { what: 'installer', version: '0.8.5' },
    name: 'Onart-Setup-0.8.5.exe',
    state: 'queued',
    received: 0,
    total: 1000,
    percent: 0,
    ...extra,
  } as const;
  return {
    run: { received: file.received, total: file.total, percent: file.percent },
    ...file,
  } satisfies ActiveDownload;
}

/** The `*.download` event of `file` in `state`, with the progress the file carries; `run` is the file's own unless the test says how far the whole download is. */
function downloadEvent(
  file: ActiveDownload,
  state: ModelDownloadEvent['state'],
  id: number,
  run?: ModelDownloadEvent['run'],
) {
  const common = {
    name: file.name,
    state,
    received: file.received,
    total: file.total,
    percent: file.percent,
    run: run ?? file.run,
  };
  const [type, data] =
    file.catalog === 'models'
      ? [
          'models.download',
          {
            target: file.target,
            role: file.role,
            ...(file.variant === undefined ? {} : { variant: file.variant }),
            ...common,
          },
        ]
      : file.catalog === 'helpers'
        ? ['helpers.download', { id: file.id, ...common }]
        : 'label' in file
          ? [`${file.catalog}.download`, { sha256: file.sha256, label: file.label, ...common }]
          : [
              `${file.catalog}.download`,
              {
                repo: file.repo,
                path: file.path,
                ...(file.catalog === 'llm' ? { role: 'model' } : { model: file.model }),
                ...common,
              },
            ];
  return { id, type, at: '2026-10-28T10:00:00.000Z', data };
}

/** The model files a stop of `target` (every model's without one) answers, as the studio does for files it holds. */
function stoppedModels(files: readonly ActiveDownload[], input: ModelCancelInput | undefined) {
  const only = input !== undefined && 'file' in input ? input.file : undefined;
  const target =
    input === undefined ? undefined : 'file' in input ? input.file.target : input.target;
  return {
    cancelled: files.flatMap((file) =>
      file.catalog === 'models' &&
      (target === undefined || file.target === target) &&
      (only === undefined || (file.role === only.role && file.variant === only.variant))
        ? [
            {
              target: file.target,
              role: file.role,
              ...(file.variant === undefined ? {} : { variant: file.variant }),
            },
          ]
        : [],
    ),
  };
}

/** A procedure of the fake that keeps its input in `calls` and answers `answer`. */
const recorded =
  (
    calls: DownloadsHandles['cancels'],
    catalog: DownloadCatalog,
    answer: (input: unknown) => unknown,
  ) =>
  (input?: unknown) => {
    calls.push({ catalog, input });
    return Promise.resolve(answer(input));
  };

/**
 * Grafts the download procedures onto a fake studio: `models.downloads` answers `files`, the four cancels are recorded
 * in `cancels` (and answer as the studio does for a file that was there), the four downloads in `queued`, `models.endedDownloads` answers `ended`
 * (and `dismissFailed` / `deleteLeftover` end a row of it, recorded in `removed`), and `send` puts a
 * `*.download` event on the stream.
 */
function withDownloads(studio: FakeStudio, files: ActiveDownload[] = []): DownloadsHandles {
  let eventId = 900;
  const handles: DownloadsHandles = {
    files,
    cancels: [],
    queued: [],
    ended: { failed: [], leftovers: [] },
    removed: [],
    send: (file, state, run) => {
      eventId += 1;
      studio.emit(downloadEvent(file, state, eventId, run));
    },
  };
  const shell = studio.client as unknown as Record<string, Record<string, unknown>>;
  const { cancels, queued, removed } = handles;
  /** An ended-file call: remembered, then the file leaves `ended`, as the studio ends its row. */
  const ending = (call: 'dismissFailed' | 'deleteLeftover') => (input: DownloadFileRef) => {
    removed.push({ call, input });
    const other = (one: DownloadFileRef): boolean =>
      downloadFileKey(one) !== downloadFileKey(input);
    handles.ended = {
      failed: handles.ended.failed.filter(other),
      leftovers: handles.ended.leftovers.filter(other),
    };
    return Promise.resolve(call === 'dismissFailed' ? { dismissed: true } : { freedBytes: 1 });
  };
  studio.client = {
    ...shell,
    models: {
      ...shell.models,
      downloads: () => Promise.resolve(structuredClone({ downloads: handles.files })),
      endedDownloads: () => Promise.resolve(structuredClone(handles.ended)),
      dismissFailed: ending('dismissFailed'),
      deleteLeftover: ending('deleteLeftover'),
      cancelDownload: recorded(cancels, 'models', (input) =>
        stoppedModels(handles.files, input as ModelCancelInput | undefined),
      ),
      download: recorded(queued, 'models', () => ({ files: [] })),
    },
    loras: {
      ...shell.loras,
      cancelDownload: recorded(cancels, 'loras', () => ({ cancelled: true })),
      download: recorded(queued, 'loras', () => ({})),
    },
    llm: {
      ...shell.llm,
      cancelDownload: recorded(cancels, 'llm', () => ({ cancelled: true })),
      download: recorded(queued, 'llm', () => ({ files: [] })),
    },
    helpers: {
      ...shell.helpers,
      cancel: recorded(cancels, 'helpers', (input) => ({
        cancelled: [(input as { id: string }).id],
      })),
      download: recorded(queued, 'helpers', () => ({})),
    },
    // an act's files stop with the act: its own cancel is the stop of their row
    // and run again by the act's own start: the update's apply, the engine's install or sync
    update: {
      ...shell.update,
      cancel: recorded(cancels, 'update', () => ({})),
      // the studio answers a press with its whole status, which the app writes into its cache
      apply: recorded(queued, 'update', () => (shell.update?.status as () => unknown)()),
    },
    // an engine that idles is stopped before its install is run again
    system: { ...shell.system, stopEngine: () => Promise.resolve({ stopped: [] }) },
    environment: {
      ...shell.environment,
      install: (input?: { engine?: 'comfy' | 'llama' }) => {
        queued.push({ catalog: input?.engine === 'llama' ? 'llama' : 'engine', input });
        return Promise.resolve({});
      },
      cancel: (input?: { engine?: 'comfy' | 'llama' }) => {
        cancels.push({ catalog: input?.engine === 'llama' ? 'llama' : 'engine', input });
        return Promise.resolve({});
      },
    },
  } as unknown as StudioClient;
  return handles;
}

/** The queue scene whose studio holds the download procedures (`files` active, `ended` kept), with the handles on them. */
export function makeDownloadsScene(files: ActiveDownload[] = [], ended?: EndedDownloads) {
  const scene = makeQueueScene();
  const downloads = withDownloads(scene.queue.gallery.studio, files);
  if (ended !== undefined) {
    downloads.ended = ended;
  }
  return { ...scene, downloads };
}
