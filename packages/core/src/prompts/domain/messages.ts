import { neutralise, renderLorasBlock } from './loras-block.ts';
import { promptCase } from './prompt-case.ts';
import { composeDescribePrompt, composeSystemPrompt } from './system-prompt.ts';

import type { LoraBrief } from './lora-brief.ts';
import type { LorasBudget } from './loras-block.ts';
import type { NoteLanguage, PromptTarget, PromptTextOverrides } from './system-prompt.ts';
import type { PromptCorrectInput, PromptPictureRole } from '@onart/contracts';

/** A piece of text in a message made of parts. */
export interface LlmTextPart {
  readonly type: 'text';
  readonly text: string;
}

/** A picture in a message made of parts: a `data:image/...;base64,...` URI (the standard OpenAI vision shape). */
export interface LlmImagePart {
  readonly type: 'image_url';
  readonly image_url: { readonly url: string };
}

/** One part of a message that carries a picture. */
export type LlmContentPart = LlmTextPart | LlmImagePart;

/**
 * One chat message in the standard OpenAI shape: plain text, or parts when the message carries a
 * picture for a vision model (llama-server with `--mmproj`).
 */
export interface LlmMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string | readonly LlmContentPart[];
}

/** The last line of the user message: the format, said once more where a small model reads best. */
export const REMINDER = 'Answer with the JSON object only.';

const block = (tag: string, text: string | undefined): string =>
  `<${tag}>${neutralise((text ?? '').trim())}</${tag}>`;

/** One picture of a request as the helper gets it: what it is, and the `data:image/...;base64,...` URI of its picture. */
export interface LlmPicture {
  readonly role: PromptPictureRole;
  readonly url: string;
  /** The picture carries the painted area's contour in red, drawn by the studio for the helper alone. */
  readonly outlined?: boolean;
}

/** What shapes the messages besides the request: the user's texts of the modes, the model the prompt is for, the `<loras>` block's room. */
export interface MessageOptions {
  /** The user's own texts of the modes. */
  readonly texts?: PromptTextOverrides | undefined;
  /** The model the prompt is for (`composeSystemPrompt`). */
  readonly target?: PromptTarget | undefined;
  /** The room the `<loras>` block may take. */
  readonly budget?: LorasBudget | undefined;
  /** The request's pictures that go with it, in order (`buildCorrectionMessages` only): each stands in a block named for its role. */
  readonly pictures?: readonly LlmPicture[] | undefined;
  /** The language of the note the helper writes; absent: English. */
  readonly language?: NoteLanguage | undefined;
}

/**
 * The chat messages of one request: the system prompt of its case, then the user message with
 * its blocks in this order: `<positive>` (edit only), `<negative>` (only when the negative is
 * open, may be empty), `<loras>` (only with `briefs`), `<instruction>` (always, may be empty in an
 * edit), then `REMINDER`. The user's own text is kept as typed apart from trimming and the neutralised tags. With `pictures` the user
 * message is made of parts: each picture in a block named for its role (`<base>`, `<reference>`…), in order, then the text.
 */
export const buildCorrectionMessages = (
  input: PromptCorrectInput,
  briefs: readonly LoraBrief[] = [],
  { texts, target, budget, pictures = [], language }: MessageOptions = {},
): LlmMessage[] => {
  const kind = promptCase(input);
  const loras = renderLorasBlock(briefs, budget);
  const text = [
    ...(kind.mode === 'edit' ? [block('positive', input.positive)] : []),
    ...(kind.negative === 'closed' ? [] : [block('negative', input.negative)]),
    ...(loras === '' ? [] : [loras]),
    block('instruction', input.instruction),
    REMINDER,
  ].join('\n');
  return [
    {
      role: 'system',
      content: composeSystemPrompt(kind, {
        loras: loras !== '',
        texts,
        target,
        pictures: pictures.map(({ role }) => role),
        outlined: pictures.some((picture) => picture.outlined === true),
        ...(language === undefined ? {} : { language }),
      }),
    },
    {
      role: 'user',
      content:
        pictures.length === 0 ? text : [...pictures.flatMap(pictureParts), { type: 'text', text }],
    },
  ];
};

/** One picture of a call as parts: its block's tags around the picture. */
const pictureParts = ({ role, url }: LlmPicture): LlmContentPart[] => [
  { type: 'text', text: `<${role}>` },
  { type: 'image_url', image_url: { url } },
  { type: 'text', text: `</${role}>` },
];

/** The text beside the picture in the user message of a description; the format reminder ends it, as in a correction. */
export const DESCRIBE_REQUEST = `Write the prompt for this picture.\n${REMINDER}`;

/**
 * The chat messages of one description: the describe system prompt, then one user message
 * made of the picture (`pictureUrl`, a `data:image/...;base64,...` URI) and `DESCRIBE_REQUEST`, which the `<loras>`
 * block precedes when there are `briefs`. `options`: as in `buildCorrectionMessages`.
 */
export const buildDescribeMessages = (
  pictureUrl: string,
  briefs: readonly LoraBrief[] = [],
  options: MessageOptions = {},
): LlmMessage[] => describeMessages('describe', pictureUrl, briefs, options);

/** The text beside the crop in the user message of a detail area's description. */
const DETAIL_REQUEST = `Write the prompt for this crop.\n${REMINDER}`;

/** What shapes a detail area's messages: the options of every call, and the person's brief for the areas. */
export interface DetailMessageOptions extends MessageOptions {
  /** The person's short brief for the areas (an `<instruction>` block beside the crop); blank or absent: the crop is described as it is. */
  readonly instruction?: string | undefined;
}

/**
 * The chat messages of one detail area's description: as `buildDescribeMessages`, with the `detail` mode's system prompt, and
 * `pictureUrl` the area's crop alone. A non-blank `options.instruction` stands in an `<instruction>` block before the request line.
 */
export const buildDetailMessages = (
  pictureUrl: string,
  briefs: readonly LoraBrief[] = [],
  options: DetailMessageOptions = {},
): LlmMessage[] => describeMessages('detail', pictureUrl, briefs, options);

/** The messages of a description of one picture, for the frame (`describe`) or one area's crop (`detail`). */
const describeMessages = (
  mode: 'describe' | 'detail',
  pictureUrl: string,
  briefs: readonly LoraBrief[],
  { texts, target, budget, language, instruction }: DetailMessageOptions,
): LlmMessage[] => {
  const asked = (instruction ?? '').trim() === '' ? [] : [block('instruction', instruction)];
  const request = [...asked, mode === 'detail' ? DETAIL_REQUEST : DESCRIBE_REQUEST].join('\n');
  const loras = renderLorasBlock(briefs, budget);
  return [
    {
      role: 'system',
      content: composeDescribePrompt({
        mode,
        loras: loras !== '',
        texts,
        target,
        ...(language === undefined ? {} : { language }),
      }),
    },
    {
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url: pictureUrl } },
        { type: 'text', text: loras === '' ? request : `${loras}\n${request}` },
      ],
    },
  ];
};
