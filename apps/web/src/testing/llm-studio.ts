import {
  demoCatalog,
  downloadedModel,
  downloadEvent,
  emptyCatalog,
  filesOf,
  hubAnswer,
  llmDetail,
  mergeOverrides,
} from './llm-catalog.ts';
import {
  cancelRunning,
  detailAnswer,
  holdGate,
  progressVia,
  queueDownload,
  reject,
} from './hub-studio.ts';
import { applyServerKey, llmServersAfter, withOneServer } from './llm-servers-fake.ts';
import { fakeSettingsStudio, shareSettings } from './settings-studio.ts';

import type { FakeError } from './hub-studio.ts';
import type { LlmCatalogState } from './llm-catalog.ts';
import type { StudioClient } from '../shared/api/index.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type {
  Facet,
  LlmDownloadEvent,
  LlmDownloadInput,
  LlmHubDetail,
  LlmHubFacetsInput,
  LlmHubFile,
  LlmHubList,
  LlmHubListInput,
  LlmHubRepo,
  LlmLocalSettings,
  LlmModelOverrides,
  LlmModelOverridesPatch,
  LlmServerStatus,
  LlmSettingsPatch,
  LlmTestResult,
} from '@onart/contracts';

/** A failure `settings.set` answers with, in the shape of the studio's INVALID_INPUT. */
export interface FakeSetError {
  /** The error's own line (oRPC's `message`). */
  message: string;
  /** The error's code; INVALID_INPUT unless given. */
  code?: string;
  /** The messages of the schema issues the studio puts in `data.issues`; the section shows the first. */
  issues?: string[];
}

/**
 * A studio that also answers `settings.set`, `settings.testLlm` and the catalog's `llm.*` procedures, for tests of the «Асистент» section.
 * `installed`, `server`, `hub` (`fetch`, `gpu`, `items`), `searches` (the answers to a wide search by its text) and `details` are
 * plain fields the test sets before it opens the section; the drivers (`send`, `progress`, `finish`, `fail`, `emitServer`, `emitHub`)
 * send the events and keep the answers in step.
 */
export interface LlmStudio extends SettingsStudio, LlmCatalogState {
  /** Whether a key was stored before the last change of the key: what `restoreApiKey` puts back. */
  keyBefore: boolean;
  /** The `llm` patch of every `settings.set` call, in order. */
  sets: LlmSettingsPatch[];
  /** How many times `settings.testLlm` was called. */
  tests: () => number;
  /** What `settings.testLlm` answers next. */
  test: LlmTestResult;
  /** Makes `settings.testLlm` fail as a call (the studio itself is not reachable) until `false`. */
  failTest: (fail: boolean) => void;
  /** The next `settings.set` fails with this error (once). */
  failNextSet: (error: FakeSetError) => void;
  /** While true, `settings.set` stores the change but sends no `settings.changed` (the event has not arrived yet). */
  holdEvents: boolean;
  /** Sends the `settings.changed` event for the settings now stored. */
  emitChanged: () => void;
  /** Every `llm.download` input, in order. */
  downloads: LlmDownloadInput[];
  /** Every `llm.cancelDownload` input, in order. */
  cancels: LlmDownloadInput[];
  /** How many `llm.restart` calls there were. */
  restarts: number;
  /** The `llm.openFolder` inputs, in order. */
  opened: { id?: string | undefined }[];
  /** The input of every `llm.hubList` call, and the repo of every `llm.hubDetail` call. */
  hubCalls: LlmHubListInput[];
  detailCalls: string[];
  /** What `llm.hubFacets` answers (the counts of the popover); none by default. */
  facets: Facet[];
  /** The input of every `llm.hubFacets` call, in order. */
  facetCalls: LlmHubFacetsInput[];
  /** The next `llm.download` / `llm.restart` is refused with this error (once). */
  refuseDownload: (error: FakeError) => void;
  refuseRestart: (error: FakeError) => void;
  /** Makes `llm.hubList` fail (the studio does not answer) until `false`. */
  failHub: (fail: boolean) => void;
  /** `llm.hubDetail` refuses with this error until `null`. */
  failDetail: (error: FakeError | null) => void;
  /** Holds `llm.hubList` unanswered; the returned function lets it answer. */
  holdHub: () => () => void;
  /** Sets a file's state in the list and the card, and sends the matching `llm.download` event. */
  send: (
    repo: string,
    path: string,
    state: LlmDownloadEvent['state'],
    extra?: { received?: number; error?: LlmDownloadEvent['error'] },
  ) => void;
  /** Sends a `downloading` event at `received` bytes. */
  progress: (repo: string, path: string, received: number) => void;
  /** The file arrives: present in the list and the card, a model of `installed` for a quant, and a `downloaded` event. */
  finish: (repo: string, path: string) => void;
  /** The file fails: missing again, and a `failed` event. */
  fail: (repo: string, path: string, reason: string) => void;
  /** Changes the server's status and sends the `llm.server` event. */
  emitServer: (patch: Partial<LlmServerStatus>) => void;
  /** Sends an `llm.hub` event. */
  emitHub: (what: 'list' | 'installed') => void;
}

/** The `settings.set` patch applied to what `settings.get` answers: a key the patch names changes; an empty `model` or `apiKey` forgets it. */
function apply(base: SettingsStudio, studio: LlmStudio, patch: LlmSettingsPatch): void {
  const llm = { ...base.settings.llm };
  if (patch.baseUrl !== undefined) {
    llm.baseUrl = patch.baseUrl.trim().replace(/\/+$/, '');
  }
  if (patch.model !== undefined) {
    const model = patch.model.trim();
    if (model === '') {
      delete llm.model;
    } else {
      llm.model = model;
    }
  }
  if (patch.temperature !== undefined) {
    llm.temperature = patch.temperature;
  }
  if (patch.source !== undefined) {
    llm.source = patch.source;
  }
  if (patch.local !== undefined) {
    llm.local = applyLocal(studio, llm.local, patch.local);
  }
  if (patch.active !== undefined) {
    // the assistant moves to the connected server named, with that server's address and key
    Object.assign(llm, llmServersAfter(llm, { active: patch.active }));
  }
  applyServerKey(studio, llm, patch);
  base.settings = { ...base.settings, llm };
}

/** One model's overrides merged in: `null` forgets them, a value equal to the recommended one is dropped. */
function mergeModel(
  studio: LlmStudio,
  models: Record<string, LlmModelOverrides>,
  id: string,
  change: LlmModelOverridesPatch | null,
): Record<string, LlmModelOverrides> {
  const model = studio.installed.find((one) => one.id === id);
  if (model === undefined) {
    return models;
  }
  // a key set to `null` is a pick forgotten
  const merged = Object.fromEntries(
    Object.entries({ ...model.overrides, ...change }).filter(([, value]) => value !== null),
  ) as LlmModelOverrides;
  const next = mergeOverrides(model, change === null ? null : merged);
  Object.assign(model, next);
  return Object.keys(next.overrides).length > 0
    ? { ...models, [id]: next.overrides }
    : Object.fromEntries(Object.entries(models).filter(([key]) => key !== id));
}

/** The studio-run models after a patch: `active` set, or forgotten by an empty text; each model's keys merged. */
function applyLocal(
  studio: LlmStudio,
  stored: LlmLocalSettings | undefined,
  patch: NonNullable<LlmSettingsPatch['local']>,
): LlmLocalSettings {
  let models: Record<string, LlmModelOverrides> = { ...stored?.models };
  for (const [id, change] of Object.entries(patch.models ?? {})) {
    models = mergeModel(studio, models, id, change);
  }
  const active = patch.active === undefined ? stored?.active : patch.active || undefined;
  return { ...(active === undefined ? {} : { active }), models };
}

interface Inner {
  nextError: FakeSetError | null;
  /** How many `settings.testLlm` calls there were, and whether they fail as calls. */
  tested: number;
  testFails: boolean;
  downloadRefusal: FakeError | null;
  restartRefusal: FakeError | null;
  hubFails: boolean;
  detailError: FakeError | null;
  hubGate: Promise<void>;
}

/** The catalog's procedures over the studio's fields. */
function catalogProcedures(studio: LlmStudio, inner: Inner): Record<string, unknown> {
  const hubList = (input: LlmHubListInput = {}) => {
    studio.hubCalls.push(structuredClone(input));
    return inner.hubGate.then((): Promise<LlmHubList> =>
      inner.hubFails
        ? Promise.reject(new Error('studio unreachable'))
        : Promise.resolve(hubAnswer(studio, input)),
    );
  };
  const hubFacets = (input: LlmHubFacetsInput) => {
    studio.facetCalls.push(structuredClone(input));
    return Promise.resolve(structuredClone(studio.facets));
  };
  const hubDetail = ({ repo }: { repo: string }): Promise<LlmHubDetail> => {
    studio.detailCalls.push(repo);
    return detailAnswer(studio.details, repo, inner.detailError);
  };
  const download = (input: LlmDownloadInput) => {
    studio.downloads.push(structuredClone(input));
    if (inner.downloadRefusal !== null) {
      const refusal = inner.downloadRefusal;
      inner.downloadRefusal = null;
      return reject(refusal);
    }
    return queueDownload(filesOf(studio, input.repo, input.path)[0], () => {
      studio.send(input.repo, input.path, 'queued');
    }).then((file) => ({ files: [file] }));
  };
  const cancelDownload = (input: LlmDownloadInput) => {
    studio.cancels.push(structuredClone(input));
    return cancelRunning(filesOf(studio, input.repo, input.path)[0]?.state.state, () => {
      studio.send(input.repo, input.path, 'cancelled');
    });
  };
  const restart = () => {
    studio.restarts += 1;
    if (inner.restartRefusal !== null) {
      const refusal = inner.restartRefusal;
      inner.restartRefusal = null;
      return reject(refusal);
    }
    return Promise.resolve(structuredClone(studio.server));
  };
  return {
    server: () => Promise.resolve(structuredClone(studio.server)),
    installed: () =>
      Promise.resolve(
        structuredClone({
          models: studio.installed,
          ...(studio.folder === undefined ? {} : { folder: studio.folder }),
        }),
      ),
    hubList,
    hubFacets,
    hubDetail,
    download,
    cancelDownload,
    restart,
    openFolder: (input: { id?: string } = {}) => {
      studio.opened.push(input);
      return Promise.resolve({ opened: true });
    },
  };
}

/** Marks a file of a repo present in the list and the card, and adds the quant to `installed`. */
function arrive(studio: LlmStudio, repo: string, file: LlmHubFile): void {
  const state = { state: 'present', name: `hf\\${repo}\\${file.path}` } as const;
  for (const one of filesOf(studio, repo, file.path)) {
    one.state = state;
  }
  const item = studio.hub.items.find((one) => one.repo === repo);
  if (item !== undefined) {
    item.installed = true;
  }
  if (file.role === 'model') {
    studio.installed.push(downloadedModel(state.name, repo, item?.name ?? repo, file));
  }
}

/** The test's hands on the event stream. */
function drivers(studio: () => LlmStudio, feed: LlmStudio['gallery']['studio']) {
  let eventId = 900;
  const at = '2026-10-19T11:30:00.000Z';
  const fileOf = (repo: string, path: string): LlmHubFile => {
    const file = filesOf(studio(), repo, path)[0];
    if (file === undefined) {
      throw new Error(`the fake has no file ${path} in ${repo}`);
    }
    return file;
  };
  const send: LlmStudio['send'] = (repo, path, state, extra) => {
    const file = fileOf(repo, path);
    const event = downloadEvent(repo, file, state, extra);
    for (const one of filesOf(studio(), repo, path)) {
      one.state =
        state === 'queued'
          ? { state: 'queued' }
          : state === 'downloading'
            ? {
                state: 'downloading',
                received: event.received,
                total: event.total,
                percent: event.percent,
              }
            : state === 'downloaded'
              ? one.state
              : { state: 'missing' };
    }
    eventId += 1;
    feed.emit({ id: eventId, type: 'llm.download', at, data: event });
  };
  return {
    send,
    progress: progressVia(send),
    finish: (repo: string, path: string) => {
      const file = fileOf(repo, path);
      arrive(studio(), repo, file);
      send(repo, path, 'downloaded', { received: file.bytes });
    },
    fail: (repo: string, path: string, reason: string) => {
      send(repo, path, 'failed', { error: { reason, message: `raw ${reason} message` } });
    },
    emitServer: (patch: Partial<LlmServerStatus>) => {
      const next = { ...studio().server, ...patch, since: at };
      studio().server = next;
      eventId += 1;
      feed.emit({ id: eventId, type: 'llm.server', at, data: next });
    },
    emitHub: (what: 'list' | 'installed') => {
      eventId += 1;
      feed.emit({ id: eventId, type: 'llm.hub', at, data: { what } });
    },
  };
}

/** The test's switches over what the procedures answer. */
function controls(inner: Inner) {
  return {
    refuseDownload: (error: FakeError) => {
      inner.downloadRefusal = error;
    },
    refuseRestart: (error: FakeError) => {
      inner.restartRefusal = error;
    },
    failHub: (fail: boolean) => {
      inner.hubFails = fail;
    },
    failDetail: (error: FakeError | null) => {
      inner.detailError = error;
    },
    holdHub: () =>
      holdGate((gate) => {
        inner.hubGate = gate;
      }),
  };
}

/** `settings.set` (applies the patch, then sends `settings.changed` unless held) and `settings.testLlm` over the studio. */
function settingsProcedures(studio: LlmStudio, base: SettingsStudio, inner: Inner) {
  return {
    set: ({ llm = {} }: { llm?: LlmSettingsPatch }) => {
      studio.sets.push(llm);
      if (inner.nextError !== null) {
        const { message, issues, code = 'INVALID_INPUT' } = inner.nextError;
        inner.nextError = null;
        return Promise.reject(
          Object.assign(new Error(message), {
            code,
            data: { issues: (issues ?? []).map((text) => ({ path: 'llm', message: text })) },
          }),
        );
      }
      apply(base, studio, llm);
      if (!studio.holdEvents) {
        studio.emitChanged();
      }
      return Promise.resolve(structuredClone(base.settings));
    },
    testLlm: () => {
      inner.tested += 1;
      return inner.testFails
        ? Promise.reject(new Error('studio unreachable'))
        : Promise.resolve(structuredClone(studio.test));
    },
  };
}

/**
 * `fakeSettingsStudio` with `settings.set` (applies the patch to the stored settings — the address, the model, the key, the temperature,
 * the source and the studio-run models — then sends `settings.changed` like the studio), `settings.testLlm` and the catalog's `llm.*`
 * procedures grafted on. Nothing the section calls is answered by anything but these. The settings of a fresh fake read as the
 * user's before the local models existed: another server, no models.
 */
export function fakeLlmStudio(
  models: readonly string[] = ['qwen3.5-9b', 'gemma-3-12b'],
): LlmStudio {
  const base = fakeSettingsStudio();
  withOneServer(base);
  let eventId = 100;
  const inner: Inner = {
    nextError: null,
    tested: 0,
    testFails: false,
    downloadRefusal: null,
    restartRefusal: null,
    hubFails: false,
    detailError: null,
    hubGate: Promise.resolve(),
  };
  const studio: LlmStudio = {
    ...base,
    ...emptyCatalog(),
    keyBefore: false,
    sets: [],
    tests: () => inner.tested,
    test: { ok: true, models: [...models] },
    failTest: (fail) => {
      inner.testFails = fail;
    },
    failNextSet: (error) => {
      inner.nextError = error;
    },
    holdEvents: false,
    emitChanged: () => {
      eventId += 1;
      base.gallery.studio.emit({
        id: eventId,
        type: 'settings.changed',
        at: '2026-10-17T10:00:00.000Z',
        data: structuredClone(base.settings),
      });
    },
    downloads: [],
    cancels: [],
    restarts: 0,
    opened: [],
    hubCalls: [],
    detailCalls: [],
    facets: [],
    facetCalls: [],
    ...controls(inner),
    ...drivers(() => studio, base.gallery.studio), // read the studio they are part of when a test calls them
  };
  // `settings` is a plain field the spread copied: keep reads and writes on one object
  shareSettings(studio, base);
  const client = base.gallery.studio.client as unknown as Record<string, Record<string, unknown>>;
  base.gallery.studio.client = {
    ...client,
    llm: { ...client.llm, ...catalogProcedures(studio, inner) },
    settings: { ...client.settings, ...settingsProcedures(studio, base, inner) },
  } as unknown as StudioClient;
  return studio;
}

/** A studio whose Hugging Face catalog is `items` (the demo catalog by default), each with its card. */
export function demoLlmStudio(items: LlmHubRepo[] = demoCatalog()): LlmStudio {
  const studio = fakeLlmStudio();
  studio.hub.items = items;
  for (const item of items) {
    studio.details[item.repo] = llmDetail(item);
  }
  return studio;
}
