import { demoCatalog } from './diffusion-catalog.ts';
import { applyParams, catalogProcedures, filesAnswer, newControls } from './diffusion-studio.ts';
import { missingTargets, presentIn, qwenInfo, QWEN } from './fake-models.ts';
import { fakeSettingsStudio, shareSettings } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { DiffusionControls, DiffusionInner } from './diffusion-studio.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type {
  ModelCancelInput,
  ModelDownloadEvent,
  ModelDownloadInput,
  ModelFileInfo,
  ModelFileRef,
  ModelFileState,
  ModelTargetFiles,
  Settings,
  SettingsSetInput,
} from '@onart/contracts';

export {
  BF16,
  DESKTOP_ROOT,
  gib,
  INT4,
  INT8,
  missingTargets,
  presentIn,
  presentTargets,
  QWEN,
  W4A8,
  WRITABLE_ROOT,
} from './fake-models.ts';

/** A failure `models.download` answers with, in the shape of the typed client's error. */
export interface FakeDownloadError {
  code?: string;
  message?: string;
  /** The error's `data`: the studio's `details` (`{ reason, needBytes, freeBytes }`…). */
  data?: unknown;
}

/**
 * A studio that also answers `models.files | download | cancelDownload` and the «Моделі зображень» catalog (`models.catalog | catalogFacets | detail`, the demo catalog
 * until the test sets `catalog`), for tests of the section.
 */
export interface ModelsStudio extends SettingsStudio, DiffusionControls {
  /**
   * Every model's files and where they stand. `models.files` with no input answers the hand models (Qwen), the post-processing and the catalog models
   * with a file on disk or queued; with `{ models }`, those models whatever their state.
   */
  targets: ModelTargetFiles[];
  /** Every `models.download` input, in order. */
  downloads: ModelDownloadInput[];
  /** Every `settings.set` input, in order (the GPU / CPU switch sends `{ devices }`, a variant pick `{ models }`). */
  sets: SettingsSetInput[];
  /** The next `settings.set` is refused with this error (once): the switch must revert. */
  refuseNextSet: (error: FakeDownloadError) => void;
  /** Holds `settings.set` unanswered; the returned function lets it answer and sends `settings.changed`. Each call holds the calls made after it. */
  holdSet: () => () => void;
  /** While `true`, `settings.set` answers but sends no `settings.changed` (the event stream dropped). */
  muteChanged: (mute: boolean) => void;
  /** How many times `models.cancelDownload` was called. */
  cancels: () => number;
  /** Every `models.cancelDownload` input, in order (`undefined` = every download; `{ target }` = one model's; `{ file }` = one file's). */
  cancelInputs: (ModelCancelInput | undefined)[];
  /** The ids of every `models.openFolder` call, in order. */
  openedFolders: string[];
  /** How many times `models.files` was called. */
  fileCalls: () => number;
  /** The next `models.download` is refused with this error (once). */
  refuseNext: (error: FakeDownloadError) => void;
  /** Makes `models.files` fail as a call until `false`. */
  failFiles: (fail: boolean) => void;
  /** Holds `models.files` unanswered (the first read of the roots takes long); the returned function lets it answer. */
  holdFiles: () => () => void;
  /** Changes one file's state in the answer (no event). `variant` names the file of a role with quants; absent = the chosen one. */
  setStatus: (target: string, role: string, status: ModelFileState, variant?: string) => void;
  /** Sends a `models.download` event for a file and keeps the answer in step (`queued` / `downloading` set the file's `download`). `variant` as above. */
  send: (
    target: string,
    role: string,
    state: ModelDownloadEvent['state'],
    extra?: {
      received?: number;
      error?: ModelDownloadEvent['error'];
      variant?: string | undefined;
    },
  ) => void;
  /** A file reaches `received` bytes: a `downloading` event. */
  progress: (target: string, role: string, received: number, variant?: string) => void;
  /** A file is whole: it becomes present in the writable root and a `downloaded` event goes out. */
  finish: (target: string, role: string, variant?: string) => void;
  /** A file fails: a `failed` event with the reason (the answer shows it missing again); of a role with quants, the chosen file (`send` names another). */
  fail: (target: string, role: string, reason: string, message?: string) => void;
}

/** The test's handles on `settings.set`: the inputs it got, a one-time refusal and a hold on its answer. */
function setControls(
  inner: Inner,
): Pick<ModelsStudio, 'sets' | 'refuseNextSet' | 'holdSet' | 'muteChanged'> {
  return {
    sets: [],
    refuseNextSet: (error) => {
      inner.setRefusal = error;
    },
    muteChanged: (mute) => {
      inner.muteChanged = mute;
    },
    holdSet: () => {
      let release = (): void => undefined;
      inner.setGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}

/** Inner state the grafted procedures share. */
interface Inner {
  refusal: FakeDownloadError | null;
  fileFails: boolean;
  gate: Promise<void>;
  cancels: number;
  fileCalls: number;
  setRefusal: FakeDownloadError | null;
  setGate: Promise<void>;
  muteChanged: boolean;
  /** The id of the last `models.download` event sent. */
  eventId: number;
  diffusion: DiffusionInner;
}

/** The variant id a role loads now: the studio's setting, else the listing's default; undefined for a file with no variants. */
function chosenId(studio: ModelsStudio, target: string, role: string): string | undefined {
  const files = studio.targets
    .find((one) => one.id === target)
    ?.files.filter((one) => one.role === role);
  const picked = studio.settings.models.variants[target]?.[role];
  return (
    files?.find((one) => one.variant?.id === picked)?.variant?.id ??
    files?.find((one) => one.variant?.default === true)?.variant?.id
  );
}

/** The file `variant` names, else the chosen one (a role without quants has the one). */
function find(studio: ModelsStudio, target: string, role: string, variant?: string): ModelFileInfo {
  const id = variant ?? chosenId(studio, target, role);
  const found = studio.targets
    .find((one) => one.id === target)
    ?.files.find((one) => one.role === role && one.variant?.id === id);
  if (found === undefined) {
    throw new Error(`no file ${target}/${role}/${id ?? ''}`);
  }
  return found;
}

/** The refs a `models.download` input names, each with its variant made explicit (an absent one is the chosen file). */
const refsOf = (studio: ModelsStudio, input: ModelDownloadInput): ModelFileRef[] =>
  'files' in input
    ? input.files.map((ref) => withVariant(ref, find(studio, ref.target, ref.role, ref.variant)))
    : studio.targets
        .filter((one) => input.targets.includes(one.id))
        .flatMap((one) =>
          [...new Set(one.files.map((file) => file.role))].map((role) => {
            const file = find(studio, one.id, role);
            return withVariant({ target: one.id, role }, file);
          }),
        );

const withVariant = (ref: ModelFileRef, file: ModelFileInfo): ModelFileRef =>
  file.variant === undefined ? ref : { ...ref, variant: file.variant.id };

/** Whether a stop names the target (every one without an input). */
const cancelsTarget = (input: ModelCancelInput | undefined, id: string): boolean =>
  input === undefined || ('file' in input ? input.file.target === id : (input.target ?? id) === id);

/** Whether a stop names the file (all of the target's files when it names no file). */
const cancelsFile = (input: ModelCancelInput | undefined, one: ModelFileInfo): boolean =>
  input === undefined ||
  !('file' in input) ||
  (input.file.role === one.role && input.file.variant === one.variant?.id);

/** Grafts `models.files | download | cancelDownload` (one model's with `{ target }`, one file's with `{ file }`, else every download) onto the studio's client. */
function graftClient(
  feed: SettingsStudio['gallery']['studio'],
  studio: ModelsStudio,
  inner: Inner,
): void {
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  const download = (input: ModelDownloadInput) => {
    studio.downloads.push(structuredClone(input));
    if (inner.refusal !== null) {
      const { code = 'CONFLICT', message = 'refused', data } = inner.refusal;
      inner.refusal = null;
      return Promise.reject(Object.assign(new Error(message), { code, data }));
    }
    const queued = refsOf(studio, input)
      .map((ref) => ({ ref, one: find(studio, ref.target, ref.role, ref.variant) }))
      .filter(({ one }) => one.status.state === 'missing');
    for (const { ref, one } of queued) {
      if (one.download === undefined) {
        studio.send(ref.target, ref.role, 'queued', { variant: ref.variant });
      }
    }
    return Promise.resolve({ queued: queued.map(({ ref, one }) => ({ ...ref, name: one.name })) });
  };
  const cancelDownload = (input?: ModelCancelInput) => {
    inner.cancels += 1;
    studio.cancelInputs.push(input === undefined ? undefined : structuredClone(input));
    const cancelled = studio.targets
      .filter((target) => cancelsTarget(input, target.id))
      .flatMap((target) =>
        target.files
          .filter((one) => one.download !== undefined && cancelsFile(input, one))
          .map((one) => ({
            target: target.id,
            role: one.role,
            ...(one.variant === undefined ? {} : { variant: one.variant.id }),
            name: one.name,
          })),
      );
    for (const ref of cancelled) {
      studio.send(ref.target, ref.role, 'cancelled', { variant: ref.variant });
    }
    return Promise.resolve({ cancelled });
  };
  const openFolder = (input: { id: string } | { drop: string }) => {
    studio.openedFolders.push('id' in input ? input.id : `drop:${input.drop}`);
    return Promise.resolve({ opened: true });
  };
  const files = (input?: { models?: string[] }) => {
    inner.fileCalls += 1;
    studio.fileInputs.push(input === undefined ? undefined : structuredClone(input));
    return inner.gate.then(() =>
      inner.fileFails
        ? Promise.reject(new Error('studio unreachable'))
        : structuredClone(filesAnswer(withChosen(studio), [QWEN], input)),
    );
  };
  const set = setProcedure(feed, studio, inner);
  feed.client = {
    ...client,
    models: {
      ...client.models,
      files,
      download,
      cancelDownload,
      openFolder,
      ...catalogProcedures(studio, () => withChosen(studio), inner.diffusion),
    },
    settings: { ...client.settings, set },
  } as unknown as StudioClient;
}

/**
 * The fake `settings.set`: it records the input, waits for the test's hold, refuses once on request, then applies a `devices` and a
 * `models` patch like the studio and sends `settings.changed` (unless muted).
 */
function setProcedure(
  feed: SettingsStudio['gallery']['studio'],
  studio: ModelsStudio,
  inner: Inner,
) {
  return (input: SettingsSetInput) => {
    studio.sets.push(structuredClone(input));
    // the refusal comes when the call's turn comes, after its hold: an earlier call can fail after a later press
    return inner.setGate.then(() => {
      if (inner.setRefusal !== null) {
        const { code = 'INVALID_INPUT', message = 'refused', data } = inner.setRefusal;
        inner.setRefusal = null;
        throw Object.assign(new Error(message), { code, data });
      }
      const settings = applyParams(
        studio.catalog,
        applyModels(studio, applyDevices(studio.settings, input), input),
        input,
      );
      studio.settings = settings;
      if (!inner.muteChanged) {
        feed.emit({
          id: studio.sets.length + 800,
          type: 'settings.changed',
          at: '2026-10-17T10:00:00.000Z',
          data: settings,
        });
      }
      return structuredClone(settings);
    });
  };
}

/** The settings after a `devices` patch, as the studio merges it: per model, `gpu` forgets the entry. */
function applyDevices(settings: Settings, input: SettingsSetInput): Settings {
  const merged = { ...settings.devices.textEncoder, ...input.devices?.textEncoder };
  const onCpu = Object.fromEntries(Object.entries(merged).filter(([, device]) => device === 'cpu'));
  return { ...settings, devices: { textEncoder: onCpu } };
}

/** The default variant of a role of a model, in the listing. */
const defaultVariant = (studio: ModelsStudio, model: string, role: string): string | undefined =>
  studio.targets
    .find((one) => one.id === model)
    ?.files.find((one) => one.role === role && one.variant?.default === true)?.variant?.id;

/** The settings after a `models` patch, as the studio merges it: per model and role, the default or `null` («Автоматично») forgets the entry (and a model left with none goes). */
function applyModels(studio: ModelsStudio, settings: Settings, input: SettingsSetInput): Settings {
  const variants: Record<string, Record<string, string>> = { ...settings.models.variants };
  for (const [model, roles] of Object.entries(input.models?.variants ?? {})) {
    const kept = Object.entries({ ...variants[model], ...roles }).flatMap(([role, id]) =>
      id === null || id === defaultVariant(studio, model, role) ? [] : [[role, id] as const],
    );
    if (kept.length === 0) {
      Reflect.deleteProperty(variants, model);
    } else {
      variants[model] = Object.fromEntries(kept);
    }
  }
  return { ...settings, models: { ...settings.models, variants } };
}

/** The target with no variant that loads on the CPU. */
const withoutCpu = (target: ModelTargetFiles): ModelTargetFiles => ({
  ...target,
  files: target.files.map((one) =>
    one.variant === undefined ? one : { ...one, variant: { ...one.variant, cpu: false } },
  ),
});

/** The listing as `models.files` answers: each variant's `chosen` flag follows the settings. */
function withChosen(studio: ModelsStudio): ModelTargetFiles[] {
  return studio.targets.map((target) => ({
    ...target,
    files: target.files.map((one) =>
      one.variant === undefined
        ? one
        : {
            ...one,
            variant: {
              ...one.variant,
              chosen: chosenId(studio, target.id, one.role) === one.variant.id,
            },
          },
    ),
  }));
}

/** What `ModelsStudio.send` takes, as one object. */
interface SentEvent {
  target: string;
  role: string;
  state: ModelDownloadEvent['state'];
  received?: number;
  error?: ModelDownloadEvent['error'];
  variant?: string | undefined;
}

/** Sends one `models.download` event and keeps the answer's `download` overlay in step (`queued` / `downloading` set it, an end drops it). */
function sendEvent(
  studio: ModelsStudio,
  feed: SettingsStudio['gallery']['studio'],
  inner: Inner,
  { target, role, state, received = 0, error, variant }: SentEvent,
): void {
  const one = find(studio, target, role, variant);
  const percent = Math.floor((received / one.bytes) * 100);
  if (state === 'queued' || state === 'downloading') {
    one.download = {
      state,
      received,
      total: one.bytes,
      percent,
      run: { received, total: one.bytes, percent },
    };
  } else {
    delete one.download;
  }
  inner.eventId += 1;
  const data: ModelDownloadEvent = {
    target,
    role,
    ...(one.variant === undefined ? {} : { variant: one.variant.id }),
    name: one.name,
    state,
    received,
    total: one.bytes,
    percent,
    run: { received, total: one.bytes, percent },
    ...(error === undefined ? {} : { error }),
  };
  feed.emit({ id: inner.eventId, type: 'models.download', at: '2026-10-17T10:00:00.000Z', data });
}

/**
 * `fakeSettingsStudio` plus the model procedures, over `targets` (everything missing). `models.download` queues the
 * missing files that are not queued yet (a `queued` event each, the answer keeps `download` in step) and a damaged or
 * present one is skipped; `models.cancelDownload` drops every queued and downloading file (a `cancelled` event each).
 * The test drives the rest with `progress`, `finish` and `fail`. A model with quants lists every one; a ref or an event names
 * a variant, and one that names none is the chosen file (`settings.models.variants`, else the default). `models.list` answers
 * Qwen-Image 2.1, whose BF16 text encoder loads on the CPU (`variant.cpu` of the listing, which is all the SPA reads) unless `encoderCpu: false` strips the flag from every variant;
 * `picks` starts the settings with these variants chosen (`{ textEncoder: 'bf16' }` for Qwen). `settings.set` applies a `devices` patch
 * (per model, `gpu` forgets) and a `models` patch (per model and role, the default forgets) like the studio and sends `settings.changed`.
 */
export function fakeModelsStudio(
  listing: ModelTargetFiles[] = missingTargets(),
  {
    encoderCpu = true,
    picks,
  }: { encoderCpu?: boolean; picks?: Readonly<Record<string, string>> } = {},
): ModelsStudio {
  // no encoder variant that loads on the CPU: «Моделі» draws no GPU / CPU switch
  const targets = encoderCpu ? listing : listing.map(withoutCpu);
  const base = fakeSettingsStudio();
  if (picks !== undefined) {
    base.settings = { ...base.settings, models: { variants: { [QWEN]: { ...picks } } } };
  }
  base.gallery.models = [qwenInfo()];
  const feed = base.gallery.studio;
  const { controls, inner: diffusion } = newControls();
  const inner: Inner = {
    refusal: null,
    fileFails: false,
    gate: Promise.resolve(),
    cancels: 0,
    fileCalls: 0,
    setRefusal: null,
    setGate: Promise.resolve(),
    muteChanged: false,
    eventId: 700,
    diffusion,
  };
  const studio: ModelsStudio = {
    ...base,
    ...controls,
    targets,
    downloads: [],
    ...setControls(inner),
    cancels: () => inner.cancels,
    cancelInputs: [],
    openedFolders: [],
    fileCalls: () => inner.fileCalls,
    refuseNext: (error) => {
      inner.refusal = error;
    },
    failFiles: (fail) => {
      inner.fileFails = fail;
    },
    holdFiles: () => {
      let release = (): void => undefined;
      inner.gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
    setStatus: (target, role, status, variant) => {
      find(studio, target, role, variant).status = status;
    },
    send: (target, role, state, extra = {}) => {
      sendEvent(studio, feed, inner, { target, role, state, ...extra });
    },
    progress: (target, role, received, variant) => {
      studio.send(target, role, 'downloading', { received, variant });
    },
    finish: (target, role, variant) => {
      const one = find(studio, target, role, variant);
      one.status = presentIn(one.name, one.folder);
      studio.send(target, role, 'downloaded', { received: one.bytes, variant });
    },
    fail: (target, role, reason, message = `raw ${reason} message`) => {
      studio.send(target, role, 'failed', { error: { reason, message } });
    },
  };
  // the catalog lists the demo models (Qwen among them): the model's page needs its catalog row; a test that wants none sets `catalog`
  studio.catalog = demoCatalog();
  shareSettings(studio, base);
  graftClient(feed, studio, inner);
  return studio;
}
