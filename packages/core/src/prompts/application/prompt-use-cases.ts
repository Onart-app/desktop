import { AppError } from '@onart/contracts';

import { guardNegative } from '../domain/guard-negative.ts';
import { guardTriggers } from '../domain/guard-triggers.ts';
import { lorasBlockInfo, lorasBudget, triggersOf } from '../domain/loras-block.ts';
import {
  buildCorrectionMessages,
  buildDescribeMessages,
  buildDetailMessages,
} from '../domain/messages.ts';
import { parseCorrection } from '../domain/parse-answer.ts';
import { recordUsage, refuseAssistantOverLimit } from '../../spend/index.ts';
import { picturesRoom } from '../domain/pictures.ts';
import { promptCase, promptKindOf } from '../domain/prompt-case.ts';
import { answerSchema, promptTargetOf } from '../domain/system-prompt.ts';

import type { AssistantSpend } from '../../spend/index.ts';
import type { LorasBudget } from '../domain/loras-block.ts';
import type { LlmMessage, LlmPicture } from '../domain/messages.ts';
import type { PromptTarget } from '../domain/system-prompt.ts';
import type {
  LlmClient,
  LlmInspection,
  LlmSettings,
  LlmSettingsSource,
  PictureSource,
  PicturesSwitch,
  PromptManifestSource,
  PromptTextSource,
  LoraBrief,
  LoraBriefSource,
  LorasBlockReport,
} from './ports.ts';
import type {
  DetailBox,
  LlmModels,
  PromptCorrectInput,
  PromptCorrection,
  PromptDescribeInput,
  PromptDescription,
  PromptDetail,
  PromptDetailInput,
  PromptMode,
  PromptPicture,
  PromptSampling,
  ProjectId,
} from '@onart/contracts';

/** Answers `prompt.correct`. */
export type CorrectPrompt = (
  input: PromptCorrectInput,
  signal?: AbortSignal,
) => Promise<PromptCorrection>;

/** Answers `prompt.describe`. */
export type DescribePrompt = (
  input: PromptDescribeInput,
  signal?: AbortSignal,
) => Promise<PromptDescription>;

/** Answers `prompt.detail`. */
export type DetailPrompts = (
  input: PromptDetailInput,
  signal?: AbortSignal,
) => Promise<PromptDetail>;

/** Answers `llm.models`. */
export type ListLlmModels = (signal?: AbortSignal) => Promise<LlmModels>;

/**
 * One chat call at the settings the call read (`input.sampling` is part of them): the model to ask, the
 * messages and the answer's schema; the reply and the model used.
 */
const ask = async (
  deps: { llm: LlmClient; assistantSpend?: AssistantSpend | undefined },
  settings: LlmSettings,
  messages: readonly LlmMessage[],
  {
    schema,
    signal,
    sampling,
  }: {
    schema: Record<string, unknown>;
    signal: AbortSignal | undefined;
    sampling: PromptSampling | undefined;
  },
): Promise<{ reply: string; model: string }> => {
  const model = await chooseModel(settings.model, deps.llm, signal);
  // a server of someone else's: a call is refused once this month's assistant spend reached its limit, and the cost its answer reports is recorded
  const paid = settings.external === true ? deps.assistantSpend : undefined;
  const provider = paid === undefined ? '' : new URL(settings.baseUrl).host;
  if (paid !== undefined) {
    refuseAssistantOverLimit(paid, { model, provider });
  }
  const onUsage =
    paid === undefined
      ? undefined
      : recordUsage(paid, { provider, model, endpoint: settings.baseUrl });
  const reply = await deps.llm.chat(
    {
      model,
      messages,
      temperature: settings.temperature,
      schema,
      ...(sampling === undefined ? {} : { sampling }),
      ...(onUsage === undefined ? {} : { onUsage }),
    },
    signal,
  );
  return { reply, model };
};

/** The briefs of the LoRAs the call names: none without a `briefs` source, a model or LoRAs. */
const briefsOf = async (
  source: LoraBriefSource | undefined,
  { model, loras }: Pick<PromptCorrectInput, 'model' | 'loras'>,
): Promise<LoraBrief[]> =>
  source === undefined || model === undefined || loras === undefined || loras.length === 0
    ? []
    : source(model, loras);

/** Tells `report` what the block came to, once per call, when there are briefs; `owner` is the id the call works for. */
const reportBlock = (
  report: ((info: LorasBlockReport) => void) | undefined,
  briefs: readonly LoraBrief[],
  { owner, budget }: { owner: string | undefined; budget: LorasBudget },
): void => {
  if (report !== undefined && briefs.length > 0) {
    const { text, trimmed } = lorasBlockInfo(briefs, budget);
    report({
      loras: briefs.length,
      blockChars: text.length,
      trimmed,
      ...(owner === undefined ? {} : { owner }),
    });
  }
};

/** The model a call writes for: the manifest of the model it names, none when it names none or the registry does not know it. */
const targetOf = (
  manifests: PromptManifestSource | undefined,
  model: PromptCorrectInput['model'],
): PromptTarget | undefined => {
  const manifest = model === undefined ? undefined : manifests?.(model);
  return manifest === undefined ? undefined : promptTargetOf(manifest);
};

/** The deps of a helper call that reads the model, the LoRAs and the settings it asks at. */
interface CallDeps {
  settings: LlmSettingsSource;
  briefs?: LoraBriefSource | undefined;
  texts?: PromptTextSource | undefined;
  manifests?: PromptManifestSource | undefined;
  onBlock?: ((info: LorasBlockReport) => void) | undefined;
}

/**
 * What a helper call gathers before it asks: the model it writes for, the LoRA briefs, the settings it reads once (the server's
 * context sizes the `<loras>` block, and the guard reads the same words the block lists) and the messages' options; the block is reported
 * on the way. `owner` is the id the call works for.
 */
const gather = async (
  deps: CallDeps,
  input: Pick<PromptCorrectInput, 'model' | 'loras' | 'projectId' | 'sampling' | 'language'>,
  owner: string | undefined,
) => {
  const target = targetOf(deps.manifests, input.model);
  const briefs = await briefsOf(deps.briefs, input);
  const settings = await deps.settings(input.sampling);
  const budget = lorasBudget(settings.contextTokens);
  reportBlock(deps.onBlock, briefs, { owner, budget });
  return {
    settings,
    options: { texts: deps.texts?.(input.projectId), target, budget, language: input.language },
    guard: (positive: string) =>
      guardTriggers(
        positive,
        briefs.flatMap((brief) => triggersOf(brief, budget)),
      ),
    briefs,
  };
};

const blank = (text: string | undefined): boolean => (text ?? '').trim() === '';

/**
 * Reads the model's reply as a correction: the one place that says what an unusable answer is.
 * @throws {AppError} `LLM_BAD_OUTPUT` when the reply cannot be read, or its prompt comes back empty.
 */
const readAnswer = (
  reply: string,
  model: string,
  { negative }: { negative: boolean },
): PromptCorrection => {
  const parsed = parseCorrection(reply, { negative });
  if (!parsed.ok) {
    throw new AppError('LLM_BAD_OUTPUT', `The model's answer cannot be used: ${parsed.reason}`, {
      details: { model },
    });
  }
  if (blank(parsed.correction.positive)) {
    throw new AppError('LLM_BAD_OUTPUT', 'The model returned an empty prompt', {
      details: { model, field: 'positive' },
    });
  }
  return parsed.correction;
};

/**
 * The model to ask: the configured one, else the first the server lists (a single-model
 * llama-server needs no setting).
 * @throws {AppError} `LLM_UNAVAILABLE` when none is configured and the server lists none.
 */
const chooseModel = async (
  configured: string | undefined,
  llm: LlmClient,
  signal: AbortSignal | undefined,
): Promise<string> => {
  if (configured !== undefined && configured !== '') {
    return configured;
  }
  const [first] = await llm.models(signal);
  if (first === undefined) {
    throw new AppError('LLM_UNAVAILABLE', 'The LLM server lists no model; pick one in settings');
  }
  return first;
};

/** What a call's messages come to in characters, without the pictures: the room the pictures are judged against. */
const textChars = (messages: readonly LlmMessage[]): number =>
  messages.reduce(
    (sum, { content }) =>
      sum +
      (typeof content === 'string'
        ? content.length
        : content.reduce((own, part) => own + (part.type === 'text' ? part.text.length : 0), 0)),
    0,
  );

/**
 * One picture of the request for the helper: with its painted area (`area`) drawn in red when the area's file can be read, else as it
 * is; `undefined` when the picture itself is gone. A file that is gone (`NOT_FOUND`) never fails the write.
 */
const readOnePicture = async (
  picture: PictureSource,
  { role, image, area }: PromptPicture,
  signal: AbortSignal | undefined,
): Promise<LlmPicture | undefined> => {
  const gone = (error: unknown): undefined => {
    if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') {
      throw error;
    }
    // a picture that is gone: the note counts what the helper saw, so nothing is lost silently
    return undefined;
  };
  if (area !== undefined) {
    const outlined = await picture(image, signal, area).catch(gone);
    if (outlined !== undefined) {
      return { role, url: outlined, outlined: true };
    }
  }
  const url = await picture(image, signal).catch(gone);
  return url === undefined ? undefined : { role, url };
};

/**
 * The request's pictures a call sends: in the request's order, as many as the helper's context leaves room for after the text
 * (`picturesRoom`), none when the mode's switch is off or the call has no way to read a picture. A picture that is gone (`NOT_FOUND`)
 * is left out, so a vanished reference never fails the write; `given` is how many the request carried, the count the note owes.
 */
const readPictures = async (
  deps: { picture?: PictureSource | undefined; sees?: PicturesSwitch | undefined },
  request: {
    pictures: readonly PromptPicture[];
    mode: PromptMode;
    projectId: ProjectId | undefined;
    room: number;
  },
  signal: AbortSignal | undefined,
): Promise<{ sent: LlmPicture[]; given: number }> => {
  const { picture, sees } = deps;
  if (
    picture === undefined ||
    sees?.(request.mode, request.projectId) !== true ||
    request.pictures.length === 0
  ) {
    return { sent: [], given: 0 };
  }
  const sent: LlmPicture[] = [];
  for (const asked of request.pictures.slice(0, request.room)) {
    const read = await readOnePicture(picture, asked, signal);
    if (read !== undefined) {
      sent.push(read);
    }
  }
  return { sent, given: request.pictures.length };
};

/** The pictures of a call: how many the helper was given (none when the switch is off), sent and saw. */
interface PictureCounts {
  readonly given: number;
  readonly sent: number;
  readonly seen: number;
}

/**
 * The note of a correction and the typed facts beside it, set exactly where the pictures reach the helper: `pictures`
 * with the count, `blind` with the helper that cannot see, neither when the mode's switch is off. The note is the model's own line;
 * the client words `pictures` and `blind`.
 */
function noteFields(
  modelNote: string | undefined,
  { given, sent, seen }: PictureCounts,
): Pick<PromptCorrection, 'note' | 'pictures' | 'blind'> {
  const blind = sent > 0 && seen === 0;
  const note = modelNote === undefined || modelNote === '' ? undefined : modelNote;
  return {
    ...(note === undefined ? {} : { note }),
    ...(given > 0 && !blind ? { pictures: { seen, given } } : {}),
    ...(blind ? { blind: true as const } : {}),
  };
}

/**
 * Builds `prompt.correct`, the prompt helper: works the case out from the input
 * (`promptCase`), asks the configured chat model with that case's system prompt and the answer's JSON
 * schema (`answerSchema`), and reads the answer. The result carries `negative` only when the input did
 * (a closed negative is never sent, returned or touched) and `note`, the model's line for the toast,
 * when it wrote one; a negative loses the items the model added that the positive shows
 * (`guardNegative`). Nothing is stored; a reply that cannot be read fails, so the caller never applies
 * half an answer. With `briefs` and a draft that names its `model` and `loras`, the
 * request carries a `<loras>` block and the answer's prompt gets any trigger word it lacks put in front
 * (`guardTriggers`); without LoRAs the request is what it always was. An `input.sampling` overrides the
 * resolved sampling for this call alone; a call without it is unchanged. The helper writes for the model the input names
 * (`manifests`: its label goes in the system prompt's model line); with none it writes for no particular model.
 * With `picture` and `sees` and `input.pictures`, the helper sees the request's pictures in their order, as many as its
 * context holds (`picturesRoom`), each in a block named for its role; the note then says how many it saw. A helper whose server
 * refuses a picture (`LLM_NO_VISION`) is asked again with the text alone and the note says so: the write never fails for that. A
 * mode whose switch (`sees`) is off sends no picture, and the call is what it always was.
 * @throws {AppError} `LLM_UNAVAILABLE` (client), `LLM_BAD_OUTPUT` when a block is missing, the
 * positive comes back empty, or an edited negative does. A new negative may come back empty.
 */
export const makeCorrectPrompt =
  (deps: {
    llm: LlmClient;
    settings: LlmSettingsSource;
    briefs?: LoraBriefSource;
    /** The user's own texts of the modes, read at every call; absent: the shipped ones. */
    texts?: PromptTextSource;
    /** Where the manifest of the model a call names comes from; absent: every call is written for no particular model. */
    manifests?: PromptManifestSource;
    /** Told what the `<loras>` block came to, once per call with LoRAs (the studio logs it). */
    onBlock?: (info: LorasBlockReport) => void;
    /** Reads a picture of the request for the helper; absent: the helper sees none. */
    picture?: PictureSource;
    /** Whether the helper sees the pictures in a mode (the switch); absent: it sees none. */
    sees?: PicturesSwitch;
    /** What a call on a priced external server is judged and recorded by; absent: no limit, no record. */
    assistantSpend?: AssistantSpend;
  }): CorrectPrompt =>
  async (input, signal) => {
    const kind = promptCase(input);
    const { briefs, settings, options, guard } = await gather(deps, input, input.projectId);
    const { sent, given } = await readPictures(
      deps,
      {
        pictures: input.pictures ?? [],
        mode: promptKindOf(kind),
        projectId: input.projectId,
        room: picturesRoom({
          contextTokens: settings.contextTokens,
          textChars: textChars(buildCorrectionMessages(input, briefs, options)),
        }),
      },
      signal,
    );
    const run = (pictures: readonly LlmPicture[]) =>
      ask(deps, settings, buildCorrectionMessages(input, briefs, { ...options, pictures }), {
        schema: answerSchema(kind),
        signal,
        sampling: input.sampling,
      });
    let seen = sent;
    const answered = await run(sent).catch((error: unknown) => {
      if (sent.length > 0 && error instanceof AppError && error.code === 'LLM_NO_VISION') {
        seen = [];
        return run([]);
      }
      throw error;
    });
    const { reply, model } = answered;
    const correction = readAnswer(reply, model, { negative: kind.negative !== 'closed' });
    if (kind.negative === 'edit' && blank(correction.negative)) {
      throw new AppError('LLM_BAD_OUTPUT', 'The model returned an empty negative prompt', {
        details: { model, field: 'negative' },
      });
    }
    const positive = guard(correction.positive);
    const noteField = noteFields(correction.note, {
      given,
      sent: sent.length,
      seen: seen.length,
    });
    return correction.negative === undefined
      ? { ...correction, ...noteField, positive }
      : {
          ...correction,
          ...noteField,
          positive,
          negative: guardNegative(correction.negative, correction.positive, input.negative),
        };
  };

/**
 * Builds `prompt.describe`, «Зображення → промт»: reads the frame's picture (`picture`, a JPEG data
 * URI of at most 1024 px), asks the configured chat model — which must see images, i.e. llama-server started
 * with `--mmproj` — with the describe system prompt and the same JSON schema as the helper's closed-negative
 * case, and reads the answer with the helper's parser. The result is the prompt and the model's note; nothing
 * is stored, and the frame's own prompt is not touched. LoRAs and `sampling`: as `makeCorrectPrompt` (the block precedes the request
 * text, the guard puts missing trigger words in front).
 * @throws {AppError} `NOT_FOUND` (picture), `LLM_UNAVAILABLE` (client), `LLM_NO_VISION` (client: a server without
 * a projector refuses the picture), `LLM_BAD_OUTPUT` when the answer has no prompt or an empty one.
 */
export const makeDescribePrompt =
  (deps: {
    llm: LlmClient;
    settings: LlmSettingsSource;
    picture: PictureSource;
    briefs?: LoraBriefSource;
    /** As in `makeCorrectPrompt`. */
    texts?: PromptTextSource;
    /** As in `makeCorrectPrompt`. */
    manifests?: PromptManifestSource;
    /** As in `makeCorrectPrompt`. */
    onBlock?: (info: LorasBlockReport) => void;
    /** As in `makeCorrectPrompt`. */
    assistantSpend?: AssistantSpend;
  }): DescribePrompt =>
  async (input, signal) => {
    const picture = await deps.picture(input.frameId, signal);
    const { briefs, settings, options, guard } = await gather(deps, input, input.frameId);
    const { reply, model } = await ask(
      deps,
      settings,
      buildDescribeMessages(picture, briefs, options),
      {
        schema: answerSchema({ negative: 'closed' }),
        signal,
        sampling: input.sampling,
      },
    );
    const correction = readAnswer(reply, model, { negative: false });
    const { note } = correction;
    const positive = guard(correction.positive);
    return note === undefined ? { positive } : { positive, note };
  };

/**
 * Builds `prompt.detail`: the prompt of each detail area of a mask, written from that area's crop of the frame alone. `areas` reads
 * the mask's detail areas with the same reader the submit uses (one owner of the boxes); each is cropped by its grown box (the
 * rectangle the redraw sees, so the helper sees the area's surroundings) through `picture` and described in its own helper call with the `detail` mode's text, one picture a call, so a prompt is never written from
 * another area's content. The calls run one after the other, in the order of the areas, and the caller puts them in one queue task
 * (the helper stays loaded across them). The answer has one entry per area, each with the area's own bounds, which the caller sends
 * back as the request's `detail.areas`; `note` is the first line a call wrote. Nothing is stored. `sampling`: as
 * `makeDescribePrompt`; the LoRAs of the input are ignored: no block is sent and no trigger word is added.
 * @throws {AppError} `NOT_FOUND` (frame), `INVALID_INPUT` (`detail-empty`, from `areas`), `LLM_UNAVAILABLE` (client), `LLM_NO_VISION`
 * (client), `LLM_BAD_OUTPUT` when an answer has no prompt or an empty one: no half answer is returned.
 */
export const makeDetailPrompts =
  (deps: {
    llm: LlmClient;
    settings: LlmSettingsSource;
    picture: PictureSource;
    /** The detail areas of a mask, in the order the submit reads them (core's `detailOf`). */
    areas: (mask: PromptDetailInput['mask'], signal?: AbortSignal) => Promise<readonly DetailBox[]>;
    briefs?: LoraBriefSource;
    /** As in `makeCorrectPrompt`. */
    texts?: PromptTextSource;
    /** As in `makeCorrectPrompt`. */
    manifests?: PromptManifestSource;
    /** As in `makeCorrectPrompt`. */
    onBlock?: (info: LorasBlockReport) => void;
    /** As in `makeCorrectPrompt`. */
    assistantSpend?: AssistantSpend;
  }): DetailPrompts =>
  async (input, signal) => {
    const boxes = await deps.areas(input.mask, signal);
    // an area's prompt describes its own crop: no LoRA block and no trigger words, which would bring another subject into it
    const { settings, options } = await gather(deps, { ...input, loras: undefined }, input.frameId);
    const areas: PromptDetail['areas'] = [];
    let note: string | undefined;
    for (const box of boxes) {
      const { x, y, width, height } = box;
      const crop = await deps.picture(input.frameId, signal, undefined, { x, y, width, height });
      const { reply, model } = await ask(
        deps,
        settings,
        buildDetailMessages(crop, [], { ...options, instruction: input.instruction }),
        { schema: answerSchema({ negative: 'closed' }), signal, sampling: input.sampling },
      );
      const correction = readAnswer(reply, model, { negative: false });
      const bounds = box.bounds ?? { x, y, width, height };
      areas.push({ bounds, positive: correction.positive });
      note ??= blank(correction.note) ? undefined : correction.note;
    }
    return note === undefined ? { areas } : { areas, note };
  };

/**
 * Builds `llm.models`: the model ids the configured server lists.
 * @throws {AppError} `LLM_UNAVAILABLE` when the server does not answer.
 */
export const makeListLlmModels =
  (deps: { llm: LlmClient }): ListLlmModels =>
  (signal) =>
    deps.llm.models(signal);

/** Answers what the configured server says of itself: its models, the knobs it reports for the chosen one, and whether it reports cost. */
export type InspectLlm = (signal?: AbortSignal) => Promise<LlmInspection>;

/**
 * Builds the connection check's read: the server's models, with the sampling knobs it reports as configurable for the chosen model and
 * whether it prices its calls.
 * @throws {AppError} `LLM_UNAVAILABLE` when the server does not answer.
 */
export const makeInspectLlm =
  (deps: { llm: LlmClient }): InspectLlm =>
  (signal) =>
    deps.llm.inspect(signal);
