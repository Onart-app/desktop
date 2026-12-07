import type { DiffusionCause, DiffusionCauseCode, LocalPart } from '@onart/contracts';

// The one table of the reasons a row cannot run: each code has its text, and a reason is built as the code and the
// text together, so nothing compares a text again. A refusal is a shape to teach the converter, never a verdict on the model.

/** A reason: the code the client words, and the text an agent reads. */
export interface Reason {
  readonly cause: DiffusionCause;
  readonly text: string;
}

/** The line for a class the engine does not have. */
export const ENGINE_UPDATE = 'The engine needs an update';

/** The reason of a template whose shape the converter has not learned, or whose build broke. */
const SHAPE_REASON = 'This template cannot be built into a model yet';

/** What a part of a model is called in the reason of its file. */
const PART_WORDS: Readonly<Record<LocalPart, string>> = {
  encoder: 'text encoder',
  vae: 'VAE',
  controlnet: 'ControlNet',
};

/** A class as a template names it, shown only when it reads as one: the text is the template's, and a reason reaches the page and the agents. */
const NODE_CLASS = /^[\w .:()|+-]{1,64}$/;

/** The text of every code; a code that carries a datum reads it from the cause. */
const TEXTS: Readonly<Record<DiffusionCauseCode, (cause: DiffusionCause) => string>> = {
  'engine-update': ({ node }) =>
    node === undefined ? ENGINE_UPDATE : `${ENGINE_UPDATE}: no node ${node}`,
  shape: ({ node }) => `${SHAPE_REASON}${node === undefined ? '' : ` (node ${node})`}`,
  'two-samplers': () =>
    'The template prepares a helper picture with a model of its own (it has two samplers): not supported yet',
  'no-text': () =>
    'The template has no prompt text: its conditions come from a file or a separate model',
  'no-sampler': () => 'This does not make an image: the template has no sampler',
  gated: () => 'The model files are gated on Hugging Face: sign in with the author’s permission',
  'file-missing': () => 'The model file is gone from Hugging Face or was renamed',
  'no-hash': () => 'Hugging Face gives no size and hash for the model file',
  'foreign-url': () => 'The model file is not on Hugging Face',
  'ambiguous-repo': () => 'The model file is in several Hugging Face repos',
  hashing: () => 'Counting the file’s fingerprint',
  unread: () => 'The family is not read',
  'bare-in-checkpoints': () => 'Only the diffusion part: it belongs in diffusion_models',
  half: () => 'The file lacks an encoder or a VAE',
  format: () => 'The family cannot be read in this format',
  shard: () => 'One part of a multi-file model',
  lora: () => 'This is a LoRA',
  foreign: () => 'A file format the engine does not read',
  part: ({ part }) =>
    `This is a part of a model: ${part === undefined ? 'model' : PART_WORDS[part]}`,
  'needs-parts': () => 'This family lacks separate encoders and VAEs',
  'two-folders': () => 'A file of this name lies in two folders',
  unreadable: () => 'The file header is not read',
  similar: ({ label }) => `Looks like ${label ?? ''}, but the file’s shape differs`,
  diffusers: () => 'Diffusers format only',
  'no-file': () => 'There is no model file the engine reads',
};

/** The text of a cause. */
export const causeText = (cause: DiffusionCause): string => TEXTS[cause.code](cause);

/** The class of a node fit to show, or `undefined`. */
const shownNode = (name: string | undefined): string | undefined =>
  name !== undefined && NODE_CLASS.test(name) ? name : undefined;

/**
 * A reason from its code and what the code carries; a `node` unfit to show is left out.
 */
export function reasonOf(
  code: DiffusionCauseCode,
  data: {
    readonly node?: string | undefined;
    readonly part?: LocalPart;
    readonly label?: string;
  } = {},
): Reason {
  const node = code === 'engine-update' || code === 'shape' ? shownNode(data.node) : undefined;
  const cause: DiffusionCause = {
    code,
    ...(node === undefined ? {} : { node }),
    ...(data.part === undefined ? {} : { part: data.part }),
    ...(data.label === undefined ? {} : { label: data.label }),
  };
  return { cause, text: causeText(cause) };
}
