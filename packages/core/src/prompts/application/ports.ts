import type { LlmMessage } from '../domain/messages.ts';
import type { LoraBrief } from '../domain/lora-brief.ts';
import type { PromptTextOverrides } from '../domain/system-prompt.ts';
import type {
  AssetId,
  DetailBounds,
  ImageRef,
  LoraUse,
  LlmKnob,
  Manifest,
  ModelId,
  ProjectId,
  PromptMode,
  PromptSampling,
} from '@onart/contracts';

/**
 * The sampling values a request sends besides the temperature: the standard `top_p` and
 * `presence_penalty`, and llama.cpp's `top_k` and `min_p`. A field that is absent is not sent, so the server's own
 * default applies. The studio's own llama-server gets the resolved ones; an external server only those a call moved (never a default), so a
 * strict OpenAI server is not refused for a field nobody asked for.
 */
export interface LlmSampling {
  readonly topP?: number | undefined;
  readonly topK?: number | undefined;
  readonly minP?: number | undefined;
  readonly presencePenalty?: number | undefined;
}

/** One chat completion request: the model id, the messages, the sampling temperature and the answer's shape. */
export interface LlmChatRequest {
  readonly model: string;
  readonly messages: readonly LlmMessage[];
  readonly temperature: number;
  /**
   * The sampling values the helper call brought for itself. The client asks its `LlmSettingsSource` with
   * them, so the sampling it sends is the one the source resolved; absent: the settings' own.
   */
  readonly sampling?: PromptSampling;
  /**
   * A JSON schema the answer must follow, sent as the standard `response_format` (`json_schema`, strict):
   * a server that constrains its output (llama-server's grammar) then always answers in it.
   */
  readonly schema?: Readonly<Record<string, unknown>>;
  /** Told what the server said the call used once it answered: its cost in the spend currency, when it reported one, and its id of the answer. */
  readonly onUsage?: (usage: LlmUsage) => void;
}

/** What a server reports of one answered call besides its text. */
export interface LlmUsage {
  /** What the call cost, in the spend currency; absent when the server reports none. */
  readonly cost?: number;
  /** The server's id of the answer. */
  readonly id?: string;
}

/** What the server at the settings' address says of itself: its models, the sampling knobs it reports for the chosen one, and whether it reports what a call costs. */
export interface LlmInspection {
  readonly models: string[];
  readonly knobs: LlmKnob[];
  readonly priced: boolean;
}

/**
 * A chat model behind the standard OpenAI API (`/chat/completions`, `/models`): llama-server,
 * Ollama, LM Studio or OpenAI itself. Infra implements it over `fetch`. Failures are
 * `LLM_UNAVAILABLE` (nothing usable answered), `LLM_NO_VISION` (the server refused a picture: no
 * projector) or `LLM_BAD_OUTPUT` (an answer of the wrong shape); an aborted `signal` is `CANCELLED`.
 */
export interface LlmClient {
  /** The text of the model's first choice. */
  chat(request: LlmChatRequest, signal?: AbortSignal): Promise<string>;
  /** The ids of the models the server lists. */
  models(signal?: AbortSignal): Promise<string[]>;
  /** The models, and what the server reports of its parameters and prices for the chosen model (none reported: no knobs, not priced). */
  inspect(signal?: AbortSignal): Promise<LlmInspection>;
}

/** The LLM server's settings, as the studio's config holds them. */
export interface LlmSettings {
  /** Up to and including `/v1`, no trailing slash. */
  readonly baseUrl: string;
  /** The model id to ask; undefined until the user picks one. */
  readonly model?: string | undefined;
  /** Sent as a bearer token when set. */
  readonly apiKey?: string | undefined;
  readonly temperature: number;
  /**
   * The rest of the sampling for the studio's own llama-server: the family profile and the model's own values
   * (`resolveSampling`). For an external server, only the values a helper call moved.
   */
  readonly sampling?: LlmSampling | undefined;
  /**
   * Set for a server of someone else's (not the studio's own): its request carries a knob only when the server reported it (the
   * temperature with its value, any other only when set), and its answer's cost is recorded. Absent: every value set goes, as for the studio's own.
   */
  readonly external?: boolean | undefined;
  /** One call's limit, in milliseconds. */
  readonly timeoutMs: number;
  /**
   * The context, in tokens, the studio's own server runs with; absent for an external server, whose context the studio
   * does not know. The `<loras>` block is sized by it.
   */
  readonly contextTokens?: number | undefined;
}

/**
 * Where the current LLM settings come from. Asked on every call, never cached, so a change in
 * the settings applies to the next correction without a restart. With `call` (a helper call's own sampling)
 * the settings are those of that one call: its values over the resolved ones, field by field; an external server gets only the
 * values the call moved. Nothing is written back.
 */
export type LlmSettingsSource = (call?: PromptSampling) => Promise<LlmSettings>;

/**
 * The picture of a frame or an imported asset as a vision model takes it: a `data:image/jpeg;base64,...` URI of the
 * image, shrunk to at most 1024 px on its long side so the request stays small. With `area` (a mask file, red = the area) the area's
 * contour is drawn on it in red, for the helper alone: nothing is saved. With `crop` (a rectangle in the picture's own pixels) only that
 * rectangle is taken, shrunk the same way; it is not combined with `area`. Infra reads and shrinks the file; the server composes it
 * from the frame and asset stores.
 * @throws {AppError} `NOT_FOUND` for an unknown frame or asset (or area file) or a file gone from disk.
 */
export type PictureSource = (
  ref: ImageRef,
  signal?: AbortSignal,
  area?: AssetId,
  crop?: DetailBounds,
) => Promise<string>;

/**
 * Whether the helper sees the pictures of a request when it writes in `mode` (the switch «Показувати асистенту зображення» of the
 * profile the call's project's workspace uses, read at every call). Absent from a call's deps: it sees none.
 */
export type PicturesSwitch = (mode: PromptMode, projectId?: ProjectId) => boolean;

export type { LoraBrief } from '../domain/lora-brief.ts';

/**
 * Gathers the briefs of the LoRAs a helper call names for `model`, in the draft's order. A name that is gone from the
 * disk, a LoRA at strength 0, a model without LoRA support and a LoRA with neither triggers nor notes are left out
 * silently: a vanished file never fails the helper.
 */
export type LoraBriefSource = (model: ModelId, uses: readonly LoraUse[]) => Promise<LoraBrief[]>;

/**
 * What one helper call sent of the `<loras>` block: how many LoRAs the draft named, the characters of the
 * block and whether anything was cut to fit. No card text, so the studio can log it.
 */
export interface LorasBlockReport {
  readonly loras: number;
  readonly blockChars: number;
  readonly trimmed: boolean;
  /**
   * The id the call works for: the draft's project of a correction, the frame a description reads; absent when
   * the call names none. The studio writes the line where that id's lines go (the anonymous session's own log).
   */
  readonly owner?: string;
}

/**
 * Where the user's own texts of the modes come from (the settings' `prompts`): the set of the call's project's workspace (the shared
 * set when the call names no project). Asked at every call, never cached, so an edit applies to the next call without a restart; a
 * mode it names no text for runs with the shipped one.
 */
export type PromptTextSource = (projectId?: ProjectId) => PromptTextOverrides;

/**
 * The manifest of a model the registry knows: the helper writes for what the model a call names takes (`promptTargetOf`).
 * A model it does not know, or none named, gets no capability lines.
 */
export type PromptManifestSource = (model: ModelId) => Manifest | undefined;
