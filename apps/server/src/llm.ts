import {
  detailOf,
  makeCorrectPrompt,
  makeDescribePrompt,
  makeDetailPrompts,
  makeInspectLlm,
  makeListLlmModels,
  makeRefBytes,
} from '@onart/core';
import { makeOpenAiClient, readMaskChannel, readPictureDataUri } from '@onart/infra';

import type { LlmConfig } from './config.ts';
import type {
  AssistantSpend,
  CorrectPrompt,
  InspectLlm,
  DescribePrompt,
  DetailPrompts,
  FrameBytes,
  GetFrame,
  IdGen,
  ListLlmModels,
  LlmRuntime,
  PictureSource,
  PicturesSwitch,
  ReadMaskChannel,
  PromptManifestSource,
  PromptTextSource,
  LoraBriefSource,
  LorasBlockReport,
} from '@onart/core';
import type {
  LlmTask,
  PromptCorrection,
  PromptCorrectInput,
  PromptDescribeInput,
  PromptDescription,
  PromptDetail,
  PromptDetailInput,
} from '@onart/contracts';

/** Who asked for an LLM call: the user's SPA, or an agent (CLI, REST, MCP). */
export type LlmAuthor = LlmTask['author'];

/**
 * What puts an LLM call in the GPU queue: the id source and the runtime, which takes the GPU lease
 * (`leasedCall`), starts the helper first when it is parked or absent under «Автоматично» and makes it ready inside the lease.
 */
export interface LeaseDeps {
  ids: IdGen;
  runtime: Pick<LlmRuntime, 'leasedCall' | 'clientSource'>;
}

/**
 * A use case behind an LLM procedure, as the router calls it: the use case's `(input, signal)` plus who
 * asked, because the call stands in the queue as that author's task.
 */
export type LeasedCall<Input, Output> = (
  input: Input,
  signal: AbortSignal | undefined,
  author: LlmAuthor,
) => Promise<Output>;

/** What `buildPrompts` is built from. */
export interface PromptDeps extends LeaseDeps {
  /**
   * The `llm` section of `config.json` now in force (the live settings store's `llm`), for `llm.models` and the settings
   * test, which always ask the external server. The calls themselves read their settings from the runtime
   * (`runtime.clientSource`: the studio's own server or this section), asked afresh after the server is ready.
   */
  settings: () => LlmConfig;
  /** The LoRAs of the draft as the helper reads them; without it the helper never mentions LoRAs. */
  briefs?: LoraBriefSource;
  /** The user's own texts of the modes, read at every call. */
  texts?: PromptTextSource;
  /** The manifest of the model a call names: the helper writes for that model (its label and dialect). */
  manifests?: PromptManifestSource;
  /** Told what each call's `<loras>` block came to: the studio logs `{ loras, blockChars, trimmed }`. */
  onBlock?: (info: LorasBlockReport) => void;
  /** The picture of a frame or an asset as the helper takes it (`pictureSource`); without it the helper sees no picture of a request. */
  picture?: PictureSource;
  /** The switches «Показувати помічнику зображення» of the modes, read at every call. */
  sees?: PicturesSwitch;
  /** The monthly limit and the record of the calls on a priced external server. */
  assistantSpend?: AssistantSpend;
}

/** The use cases behind `prompt.correct` and `llm.models`. */
export interface WiredPrompts {
  correctPrompt: LeasedCall<PromptCorrectInput, PromptCorrection>;
  listLlmModels: ListLlmModels;
}

/** The long side, in pixels, of the picture a vision model gets: detail enough to read the frame, a small request. */
const DESCRIBE_LONG_SIDE = 1024;

/** What `pictureSource` reads: the frame and asset stores and the one reader of stored pictures. */
export interface PictureStores {
  frames: Parameters<typeof makeRefBytes>[0]['frames'];
  assets: Parameters<typeof makeRefBytes>[0]['assets'];
  frameBytes: FrameBytes;
}

/**
 * The picture of a frame or an imported asset as a vision model takes it (`prompt.describe`, a helper call's pictures): the stored file
 * through the one reader (a picture of the anonymous session is opened from its sealed container), shrunk to a JPEG of at most 1024 px; with an `area` mask its contour is drawn on it in red.
 */
export const pictureSource = (stores: PictureStores): PictureSource => {
  const bytes = makeRefBytes(stores);
  return async (ref, _signal, area, crop) =>
    readPictureDataUri(
      await bytes(ref),
      DESCRIBE_LONG_SIDE,
      area === undefined ? undefined : await bytes(area),
      crop,
    );
};

/**
 * The reader of a mask's colour channels over the stored pictures (the one reader of stored pictures, so a session's mask is opened
 * from its sealed container): what the submit and `prompt.detail` both read the detail areas by.
 */
export const maskReader =
  (stores: PictureStores): ReadMaskChannel =>
  async (ref, channel) =>
    readMaskChannel(await makeRefBytes(stores)(ref), channel);

/** What a call's queue task shows besides who asked: the project it works for, which decides its side. Its label is its kind. */
type TaskFacts = Pick<LlmTask, 'projectId'>;

/**
 * Runs `call` as an LLM task of the GPU queue (`runtime.leasedCall`): it waits for the running frame, goes before the queued
 * ones, and the queue shows it (`queue.status.llm`) until it ends. The caller picks the task's id (`taskId`) so its UI can
 * find the task; the studio draws one otherwise. A helper that is parked, or absent while «Мовні моделі» is «Автоматично»,
 * is started by a `load` lease that goes first; inside the lease the runtime checks the server runs (`LLM_UNAVAILABLE`
 * `not-loaded` otherwise) before `call` reads its settings. The task names the project the call works for, so a call of the
 * anonymous session stays the session's.
 */
const leased =
  <Input extends { taskId?: string | undefined }, Output>(
    { ids, runtime }: LeaseDeps,
    kind: LlmTask['kind'],
    call: (input: Input, signal: AbortSignal | undefined) => Promise<Output>,
    taskOf: (input: Input) => Promise<TaskFacts> | TaskFacts,
  ): LeasedCall<Input, Output> =>
  async (input, signal, author) => {
    const { projectId } = await taskOf(input);
    const id = (input.taskId ?? ids.next('llmTask')) as LlmTask['id'];
    const lease = {
      id,
      kind,
      label: kind,
      author,
      ...(projectId === undefined ? {} : { projectId }),
    };
    return runtime.leasedCall({ lease, ...(signal === undefined ? {} : { signal }) }, (own) =>
      call(input, own),
    );
  };

/** `llm.models`: the ids the configured external server lists. Not a GPU task; it only asks `/models`. */
const buildListLlmModels = (settings: () => LlmConfig): ListLlmModels =>
  makeListLlmModels({ llm: makeOpenAiClient({ settings: () => Promise.resolve(settings()) }) });

/** The settings test: the ids the configured external server lists, the knobs it reports for the chosen model and whether it prices its calls. Not a GPU task. */
export const buildInspectLlm = (settings: () => LlmConfig): InspectLlm =>
  makeInspectLlm({ llm: makeOpenAiClient({ settings: () => Promise.resolve(settings()) }) });

/**
 * The prompt helper over the standard OpenAI API: infra's `fetch` client and core's
 * use cases, both reading the live LLM settings at call time. `prompt.correct` runs as an LLM task of the
 * GPU queue, labelled by its kind.
 */
export const buildPrompts = ({ settings, ids, runtime, ...sources }: PromptDeps): WiredPrompts => {
  const source = runtime.clientSource;
  const correct: CorrectPrompt = makeCorrectPrompt({
    llm: makeOpenAiClient({ settings: source }),
    settings: source,
    ...sources,
  });
  return {
    // the project only decides the call's side; its label is its kind, never a line of the prompt
    correctPrompt: leased({ ids, runtime }, 'prompt', correct, (input) => ({
      projectId: input.projectId,
    })),
    listLlmModels: buildListLlmModels(settings),
  };
};

/** What `buildDetail` is built from: the describe call's, and the reader of the mask's channels the submit also reads it by. */
export interface DetailDeps extends DescribeDeps {
  /** The reader of a mask's colour channels (the submit's own). */
  readMask: ReadMaskChannel;
}

/**
 * `prompt.detail`: the prompt of each detail area of a mask, from that area's crop alone. The areas are those `detailOf` reads for a
 * submit; every crop is one helper call, and all of them run in one task of the GPU queue (one lease, so the helper is loaded once),
 * labelled as a description.
 */
export const buildDetail = ({
  getFrame,
  ids,
  runtime,
  readMask,
  ...sources
}: DetailDeps): {
  detailPrompts: LeasedCall<PromptDetailInput, PromptDetail>;
} => {
  const source = runtime.clientSource;
  const detail: DetailPrompts = makeDetailPrompts({
    llm: makeOpenAiClient({ settings: source }),
    settings: source,
    areas: async (mask) => (await detailOf(readMask, { detail: {}, mask }))?.boxes ?? [],
    ...sources,
  });
  return {
    detailPrompts: leased({ ids, runtime }, 'describe', detail, async ({ frameId }) => ({
      projectId: (await getFrame({ id: frameId })).projectId,
    })),
  };
};

/** What `buildDescribe` is built from. */
export interface DescribeDeps extends LeaseDeps {
  /** The frame store's `frames.get`: the frame whose picture is read. */
  getFrame: GetFrame;
  /** The picture of the frame, as the helper takes it (`pictureSource`). */
  picture: PictureSource;
  /** The LoRAs of the draft as the helper reads them. */
  briefs?: LoraBriefSource;
  /** The user's own texts of the modes, read at every call. */
  texts?: PromptTextSource;
  /** As in `PromptDeps`. */
  manifests?: PromptManifestSource;
  /** As in `PromptDeps`. */
  onBlock?: (info: LorasBlockReport) => void;
  /** As in `PromptDeps`. */
  assistantSpend?: AssistantSpend;
}

/**
 * «Зображення → промт»: `prompt.describe` over the same client and settings as the helper.
 * The frame's PNG is shrunk to a JPEG of at most 1024 px (`pictureSource`) and sent as a data URI to
 * the configured model, which must see images (llama-server started with `--mmproj`). It runs as an LLM task
 * of the GPU queue, labelled by its kind.
 */
export const buildDescribe = ({
  getFrame,
  ids,
  runtime,
  ...sources
}: DescribeDeps): {
  describePrompt: LeasedCall<PromptDescribeInput, PromptDescription>;
} => {
  const source = runtime.clientSource;
  const llm = makeOpenAiClient({ settings: source });
  const describe: DescribePrompt = makeDescribePrompt({
    llm,
    settings: source,
    ...sources,
  });
  return {
    describePrompt: leased(
      { ids, runtime },
      'describe',
      describe,
      // an unknown frame is `NOT_FOUND` here, before anything stands in the queue
      // the frame's own project: a call on a frame of the anonymous session stays the session's
      async ({ frameId }) => ({ projectId: (await getFrame({ id: frameId })).projectId }),
    ),
  };
};
