import { w } from '../i18n/index.ts';
import { presenceStateOf } from '@onart/contracts';

import type { EnvironmentStatus } from '@onart/contracts';

const words = () => w().web.shared.lib.engineWords;

/** What an engine's version wears: `latest` (nothing newer is shipped) or `update` (a newer one is). */
export type VersionMark = 'latest' | 'update';

/** The tooltip of each version mark. */
export const VERSION_MARK_WORDS: Readonly<Record<VersionMark, string>> = {
  get latest() {
    return words().latestVersion;
  },
  get update() {
    return words().updateAvailable;
  },
};

/**
 * Whether the engine has nothing to run on yet: never installed, or the last install failed; `undefined` (not read yet) is not
 * absent. Read through {@link engineMissing}, which every surface uses (the readiness view, the engine guard and the status line
 * in `entities/environment`, the install watcher in `app`). The memory window does not read it: the memory status names the
 * absence itself (`engine.absent`). It is not core's `engineAbsenceOf` (the memory status's reason): that one reads the
 * engine's state too and tells «installing» apart; this one is the install state alone, and «installing» is not absent here.
 */
function engineAbsent(state: EnvironmentStatus['state'] | undefined): boolean {
  return state === 'not-installed' || state === 'failed';
}

/**
 * Whether the status says the engine has nothing to run on: {@link engineAbsent} of its `presenceStateOf`, so a failed run whose
 * install record still stands (a failed sync or reload names the `version` it left in place, and that engine works) is not missing.
 * Prefer this where the whole status is at hand.
 */
export function engineMissing(status: EnvironmentStatus | undefined): boolean {
  return status !== undefined && engineAbsent(presenceStateOf(status));
}

/** The labels of the files a model lacks as one phrase: a label said twice (the model and the VAE both BF16) is said once. */
export const fileLabelsText = (labels: readonly string[]): string =>
  [...new Set(labels)].join(', ');

/** The refusal for lack of model files, with the files named by `labels` («INT4», «BF16, INT4»): one sentence for the toast, the memory window and the readiness view. */
export const modelFilesMissingText = (labels: string): string =>
  words().modelFilesMissingText(labels);

const roleWords = (): Readonly<Record<string, string>> => ({
  diffusion: w().common.modelNoun,
  checkpoint: w().common.modelNoun,
  textEncoder: w().common.textEncoder.toLowerCase(),
  vae: 'VAE',
  lora: w().common.lora,
});

/**
 * The role of a model file as a person knows it, for a file that has no variant label to be named by: a numbered role (`diffusion2`,
 * `lora2`) reads as its base. An unknown role is said as it is.
 */
export const roleWord = (role: string): string => roleWords()[role.replace(/\d+$/, '')] ?? role;
