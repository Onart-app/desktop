import { PRODUCT_NAME } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type { InstallFailure, InstallFailureKind, InstallWay } from '@onart/contracts';

/**
 * Why an install did not finish, as a short fact, by kind (exhaustive over the contract's kinds, so a new kind cannot go unworded).
 * `other` has no word of its own: the studio's reason is shown whole in its place.
 */
const failureWords = (): Readonly<Record<InstallFailureKind, string | null>> => {
  const words = w().web.entities.environment.failure;
  return {
    network: words.network,
    'disk-full': words.diskFull,
    blocked: words.blocked,
    'runtime-missing': words.runtimeMissing,
    'foreign-folder': words.foreignFolder,
    'engine-load': words.engineLoad,
    supply: words.supply,
    other: null,
  };
};

/**
 * What the person does about it, by way (exhaustive over the contract's ways). `retry` has no line: the retry button is the way.
 * `other-folder` is also an act (the folder picker); the line says what it is for. Each way is read at use.
 */
export const WAY_WORDS: Readonly<Record<InstallWay, string | null>> = {
  retry: null,
  get 'free-space'() {
    return w().web.entities.environment.ways.freeSpace;
  },
  get 'other-folder'() {
    return w().web.entities.environment.ways.otherFolder;
  },
  get 'install-tool'() {
    return w().web.entities.environment.ways.installTool;
  },
  get 'install-runtime'() {
    return w().web.entities.environment.ways.installRuntime;
  },
  get 'reinstall-app'() {
    return w().web.entities.environment.ways.reinstallApp(PRODUCT_NAME);
  },
};

/** A failed install's typed reason in words and its way out. */
export interface FailureWords {
  /** The reason as a fact; null when the kind has no word of its own (`other`): the studio's reason stands in. */
  why: string | null;
  way: InstallWay;
  /** The way as a line; null when the retry button is the way. */
  wayText: string | null;
}

/** The words of a failure; null when the studio named none (a status from an older studio). */
export function failureWordsOf(failure: InstallFailure | undefined): FailureWords | null {
  return failure === undefined
    ? null
    : { why: failureWords()[failure.kind], way: failure.way, wayText: WAY_WORDS[failure.way] };
}
