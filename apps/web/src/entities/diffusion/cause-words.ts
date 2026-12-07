import { w } from '../../shared/i18n/index.ts';

import type { DiffusionCause, DiffusionCauseCode } from '@onart/contracts';

type Words = ReturnType<typeof causeTree>;

const causeTree = () => w().web.entities.diffusion.cause;

/** The word of every code; the codes that carry a datum read it from the cause. */
const WORDS: Readonly<Record<DiffusionCauseCode, (t: Words, cause: DiffusionCause) => string>> = {
  'engine-update': (t, cause) => t.engineUpdate(cause.node),
  shape: (t, cause) => t.shape(cause.node),
  'two-samplers': (t) => t.twoSamplers,
  'no-text': (t) => t.noText,
  'no-sampler': (t) => t.noSampler,
  gated: (t) => t.gated,
  'file-missing': (t) => t.fileMissing,
  'no-hash': (t) => t.noHash,
  'foreign-url': (t) => t.foreignUrl,
  'ambiguous-repo': (t) => t.ambiguousRepo,
  hashing: (t) => t.hashing,
  unread: (t) => t.unread,
  'bare-in-checkpoints': (t) => t.bareInCheckpoints,
  half: (t) => t.half,
  format: (t) => t.format,
  shard: (t) => t.shard,
  lora: (t) => t.lora,
  foreign: (t) => t.foreign,
  part: (t, cause) => t.part(t.parts[cause.part ?? 'unnamed']),
  'needs-parts': (t) => t.needsParts,
  'two-folders': (t) => t.twoFolders,
  unreadable: (t) => t.unreadable,
  similar: (t, cause) => t.similar(cause.label ?? ''),
  diffusers: (t) => t.diffusers,
  'no-file': (t) => t.noFile,
};

/**
 * Why a model cannot run, in the window's language, from the studio's code alone (the text beside it is for agents). A row of an old store
 * has no cause and a code this app does not know comes from a newer server: both read as a template the studio cannot build yet.
 */
export function causeWord(cause: DiffusionCause | undefined): string {
  const t = causeTree();
  const word =
    cause === undefined
      ? undefined
      : (WORDS as Record<string, (typeof WORDS)['shape']>)[cause.code];
  return word === undefined || cause === undefined ? t.shape(undefined) : word(t, cause);
}

/** Whether a cause asks for an engine update (a family the engine has no node for). */
export const needsEngineUpdate = (cause: DiffusionCause | undefined): boolean =>
  cause?.code === 'engine-update';
