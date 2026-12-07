import {
  CLI_ERROR_CODES,
  DOOR_REFUSAL,
  ERROR_CODES,
  EXIT_CODES,
  SKIP_REFUSAL,
} from '@onart/contracts';

import type { SkipRefusalReason } from '@onart/contracts';
import type { CliFailure } from './failure.ts';

/** What the hints know of the run that failed. */
export interface HintContext {
  /** The arguments of the run, as typed. */
  readonly argv: readonly string[];
  /** The words from the root to the command the run reached (`['project', 'add']`), whatever options stand before it. */
  readonly path: readonly string[];
  /** The usage line of the command the run reached, when it reached one. */
  readonly usage: string | undefined;
}

/** A detail of the failure as text, when it is one. */
const detail = (failure: CliFailure, key: string): string | undefined => {
  const value = failure.error.details?.[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

/** The command that helps when a project, a model or a model's files are the trouble, or none. */
function thingNext(failure: CliFailure): string | undefined {
  const { code } = failure.error;
  const model = detail(failure, 'model');
  if (code === ERROR_CODES.MODEL_NOT_LOADED) {
    return model === undefined ? 'onart memory' : `onart load ${model}`;
  }
  if (detail(failure, 'reason') === DOOR_REFUSAL.noHelper) {
    const kind = detail(failure, 'kind');
    return kind === undefined ? 'onart helpers' : `onart helpers --kind ${kind}`;
  }
  if (detail(failure, 'reason') === SKIP_REFUSAL.notRunning) {
    return 'onart jobs --active';
  }
  if (detail(failure, 'reason') === 'model-files') {
    return model === undefined ? 'onart models --catalog' : `onart models install ${model}`;
  }
  if (code === ERROR_CODES.NOT_FOUND) {
    if (detail(failure, 'project') !== undefined) {
      return 'onart project list';
    }
    return model === undefined ? undefined : 'onart models';
  }
  return undefined;
}

/**
 * What an agent does about each refusal of a remote model (`details.reason` of its code) and each way a call to a provider failed
 * (`PROVIDER_FAILED`'s `details.reason`). A paid call is never repeated by Onart: the words say so wherever it may have been charged.
 */
const REMOTE_HINTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  [ERROR_CODES.ENGINE_UNAVAILABLE]: {
    [DOOR_REFUSAL.providerKeyMissing]:
      "The model runs on a provider's server and the user has not stored the provider's key: tell the user (settings, the cloud section) or use a local model. Do not retry.",
  },
  [ERROR_CODES.CONFLICT]: {
    [DOOR_REFUSAL.remoteModel]:
      "A model on a provider's server has nothing to load here, and no procedure (upscale, cut-out) runs on its server: they run on the local engine.",
    [DOOR_REFUSAL.spendLimit]:
      "The request would pass the user's monthly spending limit (details.price is its estimate, details.left what remains this month): tell the user, ask for fewer frames or a smaller size, or use a local model. Do not work around it; onart cloud spend lists what was spent.",
    [DOOR_REFUSAL.priceUnknown]:
      "The user set a spending limit and the provider's price for this model could not be read, so the limit cannot be judged: tell the user (the key may be wrong, or the provider unreachable) or use a local model. Do not retry in a loop.",
  },
  [ERROR_CODES.FORBIDDEN]: {
    [DOOR_REFUSAL.agentCannotSpend]:
      'The model costs money and the user has not allowed agents to spend: tell the user, or use a local model. Do not work around it.',
  },
  [ERROR_CODES.PROVIDER_FAILED]: {
    auth: 'The provider did not accept the stored key: tell the user to check it in the settings. Do not retry.',
    balance: 'The provider has no credit left for the call: tell the user. Do not retry.',
    'rate-limit':
      'The provider is limiting the calls: wait before the next one. Onart does not repeat a call by itself.',
    refused:
      "The provider's checker flagged the picture; the call may have been charged. Change the prompt before asking again.",
    unreachable:
      'The provider did not answer or failed; the call may have been charged. Look at the job before asking again.',
    timeout:
      'The provider did not finish in time and the call was cancelled; it may have been charged. Ask again only if the picture is needed.',
    interrupted:
      'The studio restarted during the call; it may have been charged and is not repeated. Ask again only if the picture is needed.',
    redirected:
      'The server answered with a move to another address (details.to names its host); a call with the key follows no redirect. Tell the user to check the address or the service. Do not retry.',
    other:
      'The provider rejected the call: details.message is its own line. The call is not repeated.',
  },
};

/** What an agent does about each refusal of `jobs.skip` (`CONFLICT`'s `details.reason`). */
const SKIP_HINTS: Readonly<Record<SkipRefusalReason, string>> = {
  [SKIP_REFUSAL.notRunning]:
    'The job is not running in the engine (queued, finished or unknown): there is nothing to skip. Look at onart jobs --active.',
  [SKIP_REFUSAL.notSampling]:
    'The job is not sampling now (loading, decoding, or a graph that cannot stop early): ask again in a moment, or let it finish.',
  [SKIP_REFUSAL.tooEarly]: 'No step has finished yet: ask again in a moment.',
  [SKIP_REFUSAL.lastStep]:
    'The last step is running: the frame finishes whole, there is nothing to skip.',
};

/** What an agent does about each refusal of `generate.more` and `frames.areas` (`CONFLICT`'s `details.reason`). */
const MORE_HINTS: Readonly<Record<string, string>> = {
  [DOOR_REFUSAL.updating]:
    'An update is installing and the studio stops soon: no new work is taken. Wait for the new version to start (onart status), then ask again.',
  [DOOR_REFUSAL.devOnly]:
    'Only a development build of Onart keeps the pictures of the area passes: this studio is an installed one and has none. Go on without them.',
  [DOOR_REFUSAL.turnEnded]:
    'The request has no frame left queued or running: for more variants send a new request with onart run.',
  [DOOR_REFUSAL.seedTaken]:
    'The request already holds the seeds in details.seeds: leave them out, or ask a count for new random ones.',
  [DOOR_REFUSAL.notGenerate]:
    'Only a generation request gets more frames: give the trn_ id that onart run answered.',
};

/** Whether `reason` is a refusal of `jobs.skip`. */
const isSkipReason = (reason: string): reason is SkipRefusalReason =>
  Object.hasOwn(SKIP_HINTS, reason);

/** The words for a refusal of `jobs.skip` or `generate.more`, or none. */
const conflictHintOf = (reason: string): string | undefined =>
  isSkipReason(reason) ? SKIP_HINTS[reason] : MORE_HINTS[reason];

/** The words for a refusal or failure of a remote model, or none. */
const remoteHintOf = (failure: CliFailure): string | undefined => {
  const reason = detail(failure, 'reason');
  return reason === undefined ? undefined : REMOTE_HINTS[failure.error.code]?.[reason];
};

/** The words for a refusal of `jobs.skip`, `generate.more` or a remote model, or none. */
const hintOf = (failure: CliFailure): string | undefined => {
  const reason = detail(failure, 'reason');
  return (
    (failure.error.code === ERROR_CODES.CONFLICT && reason !== undefined
      ? conflictHintOf(reason)
      : undefined) ?? remoteHintOf(failure)
  );
};

/** The one command that helps after `failure`, or none: closed, no project, no model, files, a failed job or helper, not in memory, a word missing. */
function nextFor(failure: CliFailure, context: HintContext): string | undefined {
  const { code } = failure.error;
  if (code === ERROR_CODES.CONFIRM_NEEDED) {
    return `${['onart', ...context.argv].join(' ')} --yes`;
  }
  if (context.path[0] === 'up' && failure.exitCode !== EXIT_CODES.invalidInput) {
    return 'onart logs console';
  }
  if (code === CLI_ERROR_CODES.STUDIO_UNREACHABLE) {
    return 'onart up';
  }
  if (code === ERROR_CODES.LLM_UNAVAILABLE) {
    return 'onart logs llm';
  }
  if (
    code === ERROR_CODES.NOT_FOUND &&
    context.path[0] === 'models' &&
    context.path[1] === 'install'
  ) {
    return 'onart models --catalog';
  }
  return thingNext(failure) ?? failedNext(failure);
}

/**
 * The command after a refusal of a remote model (`onart models`: one that runs here), none after a failed provider call (the engine's
 * log is not where it failed), else the engine's log after a failed job.
 */
function failedNext(failure: CliFailure): string | undefined {
  const { code } = failure.error;
  if (remoteHintOf(failure) !== undefined) {
    return code === ERROR_CODES.PROVIDER_FAILED ? undefined : 'onart models';
  }
  return failure.exitCode === EXIT_CODES.jobFailed && code !== ERROR_CODES.INTERNAL
    ? 'onart logs engine --errors'
    : undefined;
}

/**
 * `failure` with the two fields that let an agent recover without reading help: `usage` (the command's usage line, for a refused
 * input) and `next` (the one command that helps). Fields a command already set stay.
 */
export function withHints(failure: CliFailure, context: HintContext): CliFailure {
  const usage =
    failure.error.usage ??
    (failure.error.code === ERROR_CODES.INVALID_INPUT ? context.usage : undefined);
  const next = failure.error.next ?? nextFor(failure, context);
  const hint = detail(failure, 'hint') === undefined ? hintOf(failure) : undefined;
  if (usage === undefined && next === undefined && hint === undefined) {
    return failure;
  }
  return {
    ...failure,
    error: {
      ...failure.error,
      ...(hint !== undefined && { details: { ...failure.error.details, hint } }),
      ...(usage !== undefined && { usage }),
      ...(next !== undefined && { next }),
    },
  };
}
