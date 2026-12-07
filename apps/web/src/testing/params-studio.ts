import { changedBuiltinNegatives } from '@onart/contracts';

import { makeFakeStudio } from './fake-studio.ts';

import type { FakeStudio } from './fake-studio.ts';
import { qwenInfo, stubInfo } from './fake-models.ts';
import { frameFixture } from './fixtures.ts';
import { detailApi } from './params-detail.ts';
import { paramsLorasApi } from './params-loras.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type {
  Asset,
  AssetUploadInput,
  Frame,
  FrameSize,
  FrameSizeInput,
  FrameId,
  GenerationRequest,
  Job,
  LoraEntry,
  LoraRecommendation,
  ModelInfo,
  Preset,
  PresetKind,
  ProjectId,
  PromptCorrectInput,
  PromptCorrection,
  PromptDescribeInput,
  PromptDescription,
  PromptDetail,
  PromptDetailInput,
  SavedProfile,
  Turn,
} from '@onart/contracts';

/** A code-carrying error, as the typed client throws for a studio error. */
export const studioError = (code: string, message: string): Error =>
  Object.assign(new Error(message), { code });

/** The `CONFLICT` of a refused `presets.update`, with its typed `data`: `builtin` (the built-in itself) or `duplicate` (the preset holding the text). */
const updateRefusal = (reason: 'builtin' | 'duplicate', id: string): Error =>
  Object.assign(studioError('CONFLICT', reason), { data: { reason, id } });

/** A plain copy of a value that may be a reactive proxy (the SPA passes query data back to the studio). */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const padded = (n: number): string => String(n).padStart(10, '0');

/** The first words of a text, at most 24 characters, cut at a word: the name the studio gives a saved text. */
const autoName = (text: string): string => {
  let name = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = name === '' ? word : `${name} ${word}`;
    if (next.length > 24) {
      break;
    }
    name = next;
  }
  return name === '' ? text.slice(0, 24) : name;
};

const normal = (text: string): string => text.trim().replaceAll(/\s+/g, ' ').toLowerCase();

/** A catalog file; `compatibility` defaults to compatible. */
export const loraEntry = (name: string, over: Partial<LoraEntry> = {}): LoraEntry => ({
  name,
  sha256: null,
  sizeBytes: 1,
  modifiedAt: '2026-10-17T10:00:00.000Z',
  path: { win: `E:\\loras\\${name}`, wsl: `/mnt/e/loras/${name}` },
  compatibility: 'compatible',
  triggerWords: [],
  label: (name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]+$/, ''),
  triggerSource: null,
  ...over,
});

/** A saved profile of the user for the Qwen model. */
export const savedProfile = (
  n: number,
  name: string,
  values: SavedProfile['values'],
  model = 'qwen-image-2.1',
): SavedProfile => ({
  id: `prf_${padded(n)}`,
  model,
  name,
  values,
  createdAt: '2026-10-17T10:00:00.000Z',
});

/** A saved text chip. */
export const preset = (n: number, kind: PresetKind, name: string, text = name): Preset => ({
  id: `pre_${padded(n)}`,
  kind,
  name,
  text,
  builtin: false,
});

/** `presets.restoreBuiltin`: a changed original is reset, a gone one made again (at the end of the kind: the fake's order is not the point). */
const restoreBuiltin = (studio: ParamsStudio): { restored: string[] } => {
  const global = studio.presets.filter(
    (one) => one.kind === 'negative' && one.projectId === undefined,
  );
  const restored: string[] = [];
  for (const original of changedBuiltinNegatives(global)) {
    const row = studio.presets.find((one) => one.id === original.id);
    if (row === undefined) {
      studio.presets.push({ ...original, kind: 'negative', builtin: true });
    } else {
      Object.assign(row, { name: original.name, text: original.text });
    }
    restored.push(original.id);
  }
  return { restored };
};

/** An in-memory studio for the parameters panel: its data, and a record of what the panel sent. */
export interface ParamsStudio {
  /** The base fake the panel's procedures are added to: its projects, events and status. */
  base: FakeStudio;
  client: StudioClient;
  models: ModelInfo[];
  profiles: SavedProfile[];
  presets: Preset[];
  loras: LoraEntry[];
  /** What `loras.recommended` answers, by LoRA name; a LoRA with no entry states nothing. */
  recommended: Record<string, Partial<LoraRecommendation>>;
  /** The frames `frames.get` knows; `frames.list` lists the ones in `timed`. */
  frames: Map<FrameId, Frame>;
  /** The turns `threads.get` answers (a frame's stored request is read from its turn). */
  turns: Turn[];
  /** What `frames.list` answers (the estimate reads their run times). */
  timed: Frame[];
  /** The id of every profile `profiles.update` wrote into, in order. */
  updated: string[];
  /** Every `generate.submit` input, in order. */
  submitted: GenerationRequest[];
  /** Every `generate.size` input, in order (the preview of an edit's size). */
  sized: FrameSizeInput[];
  /** Every `prompt.correct` input, in order. */
  corrected: PromptCorrectInput[];
  /** Every `prompt.describe` input, in order. */
  described: PromptDescribeInput[];
  /** Every `prompt.detail` input, in order. */
  detailed: PromptDetailInput[];
  /** Every `assets.upload` input, in order (the refs zone sends the bytes of the file). */
  uploaded: AssetUploadInput[];
  /** How many times the LoRA folder was opened. */
  folderOpened: number;
  /** What `prompt.correct` answers; replace it to change the answer or to fail. */
  correction: (input: PromptCorrectInput) => Promise<PromptCorrection>;
  /** What `prompt.describe` answers; replace it to change the answer or to fail. */
  description: (input: PromptDescribeInput) => Promise<PromptDescription>;
  /** What `prompt.detail` answers; replace it to change the answer or to fail. */
  detailing: (input: PromptDetailInput) => Promise<PromptDetail>;
  /** Makes `generate.submit` fail with this error. */
  submitFails: Error | null;
  /** While set, `generate.size` answers only once it settles (the studio still working out a frame's size). */
  sizeGate: Promise<void> | null;
  /** The seed `jobs.get` reports for the studio's random draw. */
  drawnSeed: number;
}

/** The next studio-made id with this prefix. */
type NextId = <P extends string>(prefix: P) => `${P}_${string}`;

/** `profiles.*` over `studio.profiles`: a name is unique within a model (`CONFLICT`). */
const profilesApi = (studio: ParamsStudio, nextId: NextId) => ({
  list: (input: { model?: string }) =>
    Promise.resolve(
      structuredClone(
        studio.profiles.filter((one) => input.model === undefined || one.model === input.model),
      ),
    ),
  save: (input: { model: string; name: string; values: SavedProfile['values'] }) => {
    if (studio.profiles.some((one) => one.model === input.model && one.name === input.name)) {
      return Promise.reject(studioError('CONFLICT', 'name taken'));
    }
    const created = {
      ...savedProfile(0, input.name, plain(input.values), input.model),
      id: nextId('prf'),
    };
    studio.profiles.push(created);
    return Promise.resolve(structuredClone(created));
  },
  rename: (input: { id: string; name: string }) => {
    const row = studio.profiles.find((one) => one.id === input.id);
    if (row === undefined) {
      return Promise.reject(studioError('NOT_FOUND', 'no profile'));
    }
    if (studio.profiles.some((one) => one.model === row.model && one.name === input.name)) {
      return Promise.reject(studioError('CONFLICT', 'name taken'));
    }
    row.name = input.name;
    return Promise.resolve(structuredClone(row));
  },
  update: (input: { id: string; values: SavedProfile['values'] }) => {
    const row = studio.profiles.find((one) => one.id === input.id);
    if (row === undefined) {
      return Promise.reject(studioError('NOT_FOUND', 'no profile'));
    }
    row.values = plain(input.values);
    studio.updated.push(row.id);
    return Promise.resolve(structuredClone(row));
  },
  delete: (input: { id: string }) => {
    studio.profiles = studio.profiles.filter((one) => one.id !== input.id);
    return Promise.resolve({ id: input.id });
  },
});

/** Changes one row; `change` returns the error that refuses it, else the row’s copy comes back (an unknown id is `NOT_FOUND`). */
const changePreset = (
  studio: ParamsStudio,
  id: string,
  change: (row: Preset) => Error | undefined,
): Promise<Preset> => {
  const row = studio.presets.find((one) => one.id === id);
  if (row === undefined) {
    return Promise.reject(studioError('NOT_FOUND', 'no preset'));
  }
  const refusal = change(row);
  return refusal === undefined ? Promise.resolve(structuredClone(row)) : Promise.reject(refusal);
};

/** `presets.*` over `studio.presets`: the same text twice is not added (`duplicate`); an update writes the trimmed text, refused for a built-in (`builtin`) and a held text (`duplicate`). */
const presetsApi = (studio: ParamsStudio, nextId: NextId) => {
  const kindOf = (kind: PresetKind): Preset[] => studio.presets.filter((one) => one.kind === kind);
  /** The texts of one place of a kind: a project's own, or the global ones. */
  const placeOf = (kind: PresetKind, projectId: ProjectId | undefined): Preset[] =>
    kindOf(kind).filter((one) => one.projectId === projectId);
  const editPreset = (id: string, change: (row: Preset) => Error | undefined) =>
    changePreset(studio, id, change);
  return {
    // the project's own texts first, then the global ones
    list: (input: { kind: PresetKind; projectId?: ProjectId }) =>
      Promise.resolve(
        structuredClone([
          ...(input.projectId === undefined ? [] : placeOf(input.kind, input.projectId)),
          ...placeOf(input.kind, undefined),
        ]),
      ),
    save: (input: {
      kind: PresetKind;
      projectId?: ProjectId;
      text: string;
      name?: string;
      index?: number;
    }) => {
      const same = placeOf(input.kind, input.projectId).find(
        (one) => normal(one.text) === normal(input.text),
      );
      if (same !== undefined) {
        return Promise.resolve({ preset: structuredClone(same), duplicate: true });
      }
      const created: Preset = {
        id: nextId('pre'),
        kind: input.kind,
        name: input.name ?? autoName(input.text.trim()),
        text: input.text,
        ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
        builtin: false,
      };
      // `index` puts the new chip at that place of its kind and project, as the studio's single step does
      const before =
        input.index === undefined ? undefined : placeOf(input.kind, input.projectId)[input.index];
      if (before === undefined) {
        studio.presets.push(created);
      } else {
        studio.presets.splice(studio.presets.indexOf(before), 0, created);
      }
      return Promise.resolve({ preset: structuredClone(created), duplicate: false });
    },
    rename: (input: { id: string; name: string }) =>
      editPreset(input.id, (row) => {
        row.name = input.name;
        return undefined;
      }),
    update: (input: { id: string; text: string }) =>
      editPreset(input.id, (row) => {
        const other = kindOf(row.kind).find(
          (one) => one.id !== row.id && normal(one.text) === normal(input.text),
        );
        const held = row.builtin ? row : other;
        if (held !== undefined) {
          return updateRefusal(row.builtin ? 'builtin' : 'duplicate', held.id);
        }
        row.text = input.text.trim();
        return undefined;
      }),
    delete: (input: { id: string }) => {
      studio.presets = studio.presets.filter((one) => one.id !== input.id);
      return Promise.resolve({ id: input.id });
    },
    restoreBuiltin: () => Promise.resolve(restoreBuiltin(studio)),
    // `ids` first in this order, the rest of the kind after them
    reorder: (input: { kind: PresetKind; ids: string[] }) => {
      const own = kindOf(input.kind);
      const first = input.ids.flatMap((id) => own.filter((one) => one.id === id));
      const rest = own.filter((one) => !input.ids.includes(one.id));
      studio.presets = [
        ...studio.presets.filter((one) => one.kind !== input.kind),
        ...first,
        ...rest,
      ];
      return Promise.resolve(structuredClone([...first, ...rest]));
    },
  };
};

/** `generate.submit` and `jobs.get`: the request is recorded, the job reports the drawn seed. */
const generationApi = (studio: ParamsStudio) => ({
  submit: (input: GenerationRequest) => {
    studio.submitted.push(input);
    if (studio.submitFails !== null) {
      return Promise.reject(studio.submitFails);
    }
    // the Nth submit is the Nth turn, so an act of several turns can be told apart
    const nth = String(studio.submitted.length).padStart(10, '0');
    return Promise.resolve({
      turnId: `trn_${nth}`,
      jobIds: [`job_${nth}`],
      cached: [],
      warnings: [],
    });
  },
  getJob: () => Promise.resolve({ seed: studio.drawnSeed } as Job),
  /** `generate.size`: a reference wider than tall — the area `size` (default 1024) as a 512 px wider, 512 px shorter frame. */
  size: async (input: FrameSizeInput): Promise<FrameSize> => {
    studio.sized.push(plain(input));
    await studio.sizeGate;
    const side = input.size ?? 1024;
    return { mode: input.mode, width: side + 256, height: side - 256, warnings: [] };
  },
});

/** `assets.upload`: records the call and answers a 64 × 64 PNG named after the file. */
const uploadAsset = (
  studio: ParamsStudio,
  nextId: NextId,
  input: AssetUploadInput,
): Promise<Asset> => {
  studio.uploaded.push(input);
  const path = `E:\\out\\_refs\\${input.file.name}`;
  return Promise.resolve({
    id: nextId('ast'),
    projectId: input.projectId,
    sha256: 'c'.repeat(64),
    name: input.file.name,
    format: 'png',
    width: 64,
    height: 64,
    path: { win: path, wsl: path },
    createdAt: '2026-10-17T10:00:00.000Z',
  });
};

/** What `prompt.correct` answers by default. */
const correctionApi = (input: PromptCorrectInput): Promise<PromptCorrection> =>
  Promise.resolve({
    positive:
      input.positive.trim() === ''
        ? `${input.instruction ?? ''} (written)`
        : `${input.positive} (better)`,
    ...(input.negative === undefined ? {} : { negative: `${input.negative} (negative)`.trim() }),
  });

/** What `prompt.describe` answers by default. */
const describeApi = (input: PromptDescribeInput): Promise<PromptDescription> =>
  Promise.resolve({ positive: `description ${input.frameId}`, note: 'Described: test.' });

/**
 * Makes the studio know these gallery frames, alive: the panel reads every reference's record, and one the studio does not know
 * counts as gone. A frame a test set up itself is kept. Returns the studio.
 */
export function holdFrames<S extends { frames: Map<FrameId, Frame> }>(
  studio: S,
  ids: readonly FrameId[],
): S {
  for (const id of ids) {
    if (!studio.frames.has(id)) {
      studio.frames.set(id, frameFixture(id));
    }
  }
  return studio;
}

/**
 *A fake studio that answers what the parameters panel calls: `threads.get` (the turns), `models.list` (Qwen and the stub),
 * `profiles.*` (`update` too), `presets.*`, `loras.*`, `prompt.correct`, `generate.submit`, `jobs.get`, `frames.get`
 * and `frames.list`, `assets.upload`. Saves, renames and deletes change the lists, as the studio would.
 */
export function fakeParamsStudio(): ParamsStudio {
  const base = makeFakeStudio();
  let counter = 100;
  const nextId: NextId = (prefix) => {
    counter += 1;
    return `${prefix}_${padded(counter)}`;
  };
  const studio: ParamsStudio = {
    base,
    client: base.client,
    models: [qwenInfo(), stubInfo()],
    profiles: [],
    presets: [],
    loras: [],
    recommended: {},
    frames: new Map(),
    turns: [],
    timed: [],
    updated: [],
    submitted: [],
    sized: [],
    corrected: [],
    described: [],
    detailed: [],
    uploaded: [],
    folderOpened: 0,
    correction: correctionApi,
    description: describeApi,
    detailing: detailApi,
    submitFails: null,
    sizeGate: null,
    drawnSeed: 123456,
  };
  const generation = generationApi(studio);
  const { client: stubs } = base;
  studio.client = {
    ...stubs,
    models: { ...stubs.models, list: () => Promise.resolve(structuredClone(studio.models)) },
    profiles: { ...stubs.profiles, ...profilesApi(studio, nextId) },
    presets: { ...stubs.presets, ...presetsApi(studio, nextId) },
    loras: { ...stubs.loras, ...paramsLorasApi(studio) },
    prompt: {
      ...stubs.prompt,
      correct: (input: PromptCorrectInput) => {
        studio.corrected.push(input);
        return studio.correction(input);
      },
      describe: (input: PromptDescribeInput) => {
        studio.described.push(input);
        return studio.description(input);
      },
      detail: (input: PromptDetailInput) => {
        studio.detailed.push(input);
        return studio.detailing(input);
      },
    },
    generate: { ...stubs.generate, submit: generation.submit, size: generation.size },
    jobs: { ...stubs.jobs, get: generation.getJob },
    threads: {
      ...stubs.threads,
      get: () =>
        Promise.resolve({ thread: { id: 'thr_0000000001' }, turns: structuredClone(studio.turns) }),
    },
    frames: {
      ...stubs.frames,
      get: ({ id }: { id: FrameId }) => {
        const frame = studio.frames.get(id);
        return frame === undefined
          ? Promise.reject(studioError('NOT_FOUND', 'no frame'))
          : Promise.resolve(structuredClone(frame));
      },
      list: () => Promise.resolve({ items: structuredClone(studio.timed), nextCursor: null }),
    },
    assets: {
      ...stubs.assets,
      upload: (input: AssetUploadInput) => uploadAsset(studio, nextId, input),
    },
  } as unknown as StudioClient;
  return studio;
}
