import { randomInt } from 'node:crypto';

import {
  expandMatrix,
  GenerationRequestSchema,
  MAX_ACT_FRAMES,
  SEED_LIMIT,
  SubmitResultSchema,
  sharedSeeds,
} from '@onart/contracts';

import { CliAbort, invalidInput, invalidSchema } from './failure.ts';
import { askChange, succeed } from './studio-call.ts';
import { waitForTurn } from './wait.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { WaitSettings } from './wait.ts';
import type { GenerationRequest, Seeds, SubmitResult } from '@onart/contracts';

/** The prompts of one `onart run --expand` and the seeds all of them use. */
export interface Matrix {
  readonly prompts: readonly string[];
  readonly seeds: readonly number[];
}

/**
 * `--expand`: the `{a|b}` groups of the prompt as one prompt per combination, all on ONE set of seeds (drawn here when
 * the request asks for a count, as the studio would draw a different set for each request). `undefined` when the prompt has no group
 * to expand: the run stays one request, exactly as without the option. The total (prompts × seeds) is at most `MAX_ACT_FRAMES`.
 */
export function matrixOf(
  prompt: string,
  seeds: Seeds | undefined,
): Matrix | CliFailure | undefined {
  let prompts: string[];
  try {
    prompts = expandMatrix(prompt);
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
  if (prompts.length === 1) {
    return undefined;
  }
  if (prompts.some((one) => one.trim() === '')) {
    return invalidInput('--expand makes an empty prompt: a combination has no text');
  }
  const shared = sharedSeeds(seeds, () => randomInt(SEED_LIMIT));
  const total = prompts.length * shared.length;
  if (total > MAX_ACT_FRAMES) {
    return invalidInput(
      `--expand makes ${String(prompts.length)} prompts of ${String(shared.length)} seed(s) each: ${String(total)} frames; one run takes at most ${String(MAX_ACT_FRAMES)}`,
      { prompts: prompts.length, seeds: shared.length, limit: MAX_ACT_FRAMES },
    );
  }
  return { prompts, seeds: shared };
}

/** One request per combination of `matrix`: the base request with that prompt and the shared seeds, checked against the contract. */
export function matrixRequests(base: GenerationRequest, matrix: Matrix): GenerationRequest[] {
  return matrix.prompts.map((prompt) => {
    const parsed = GenerationRequestSchema.safeParse({
      ...base,
      prompt,
      seeds: [...matrix.seeds],
    });
    if (!parsed.success) {
      throw new CliAbort(invalidSchema('Invalid request', parsed.error.issues));
    }
    return parsed.data;
  });
}

/** What the turns of a matrix run need besides the requests. */
export interface MatrixRun {
  readonly requests: readonly GenerationRequest[];
  /** Warnings of the run (a saved profile's), on the first turn. */
  readonly warnings: readonly string[];
  /** `--wait`: how long the whole run may take; absent: print the queued turns. */
  readonly wait: WaitSettings | undefined;
}

/** Submits the requests one after another (each new turn goes on `turnIds` at once) and prints the turns or, with `--wait`, their reports. */
async function submitAndFollow(
  ctx: StudioContext,
  run: MatrixRun,
  where: { projectId: string; threadId: string },
  turnIds: string[],
): Promise<CliOutcome> {
  const submitted: { prompt: string; result: SubmitResult }[] = [];
  for (const request of run.requests) {
    const result = await askChange(ctx, 'generate.submit', SubmitResultSchema, (client, options) =>
      client.generate.submit(request, options),
    );
    turnIds.push(result.turnId);
    submitted.push({
      prompt: request.prompt,
      result:
        submitted.length === 0
          ? { ...result, warnings: [...run.warnings, ...result.warnings] }
          : result,
    });
  }
  if (run.wait === undefined) {
    return succeed(
      {
        ...where,
        turnIds,
        turns: submitted.map(({ prompt, result }) => ({ prompt, ...result })),
      },
      `${String(turnIds.length)} turns queued (${turnIds.join(', ')}); follow with: onart jobs --turn <turn>`,
    );
  }
  const deadline = Date.now() + run.wait.timeoutMs;
  const reports: unknown[] = [];
  for (const { prompt, result } of submitted) {
    const settings = {
      ...run.wait,
      timeoutMs: Math.max(deadline - Date.now(), 0),
      limitMs: run.wait.timeoutMs,
    };
    const outcome = await waitForTurn(ctx, result, settings, { prompt });
    if ('error' in outcome) {
      return outcome;
    }
    reports.push(outcome.result);
  }
  return succeed({ ...where, turnIds, turns: reports }, `${String(reports.length)} turns ready`);
}

/**
 * Submits the matrix's requests, each its own turn (`generate.submit`), and prints `{ projectId, threadId, turnIds, turns }`, one
 * entry per combination with its `prompt`: the queued turn, or with `--wait` its report (one deadline for all of them). Any failure
 * ends the run; once a turn is queued its `details.turnIds` names every turn so far, so `onart wait` resumes them and nothing is repeated.
 */
export async function runMatrix(
  ctx: StudioContext,
  run: MatrixRun,
  where: { projectId: string; threadId: string },
): Promise<CliOutcome> {
  const turnIds: string[] = [];
  const naming = (failure: CliFailure): CliFailure =>
    turnIds.length === 0
      ? failure
      : { ...failure, error: { ...failure.error, details: { ...failure.error.details, turnIds } } };
  try {
    const outcome = await submitAndFollow(ctx, run, where, turnIds);
    return 'error' in outcome ? naming(outcome) : outcome;
  } catch (error) {
    if (error instanceof CliAbort) {
      return naming(error.failure);
    }
    throw error;
  }
}
