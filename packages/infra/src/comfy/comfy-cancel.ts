import { performance } from 'node:perf_hooks';

import { cancelled, engineSilent, engineStalled } from './comfy-errors.ts';
import { comfyCall, comfyGetWithin } from './comfy-http.ts';
import { queueHolds } from './comfy-messages.ts';

import type { RunTracker } from './comfy-run.ts';
import type { AppError } from '@onart/contracts';

// Cancelling a running prompt and watching one for silence (`comfy-engine.ts`).

const CANCEL_POLL_MS = 250;
/** After the prompt left the queue, how long its closing message may still take. */
const CANCEL_GRACE_MS = 500;
/** The most a cancel waits for ComfyUI to drop the prompt: a job cancelled while it runs has ended within this budget. */
export const COMFY_CANCEL_WAIT_MS = 30_000;

/** Resolves after `ms`, or as soon as `until` settles. */
const pause = (ms: number, until: Promise<unknown>): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    void until.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });

/**
 * Stops a prompt: out of the queue if it waits there, interrupted if it runs, then waits for
 * its `execution_interrupted` or for the prompt to leave `GET /queue`, and ends the run as
 * `CANCELLED` either way. Never rejects.
 */
export const cancelPrompt = async (
  port: number,
  promptId: string,
  tracker: RunTracker,
): Promise<void> => {
  const ended = tracker.done.then(
    () => undefined,
    () => undefined,
  );
  await comfyCall(port, 'POST', '/queue', { delete: [promptId] }).catch(() => undefined);
  await comfyCall(port, 'POST', '/interrupt', { prompt_id: promptId }).catch(() => undefined);
  const deadline = performance.now() + COMFY_CANCEL_WAIT_MS;
  while (!tracker.settled() && performance.now() < deadline) {
    const listing = await comfyCall(port, 'GET', '/queue').catch(() => undefined);
    const held = queueHolds(listing?.body, promptId);
    if (held !== true) {
      // Gone (or the engine does not answer): its closing message, if any, is already on the way.
      await pause(CANCEL_GRACE_MS, ended);
      break;
    }
    await pause(CANCEL_POLL_MS, ended);
  }
  tracker.fail(cancelled());
};

/** A countdown that fires when the run it watches goes silent. */
export interface Watchdog {
  /** (Re)starts the countdown once armed. */
  touch(): void;
  arm(): void;
  stop(): void;
}

/** How long the ask «does the engine still list this prompt» waits for `GET /queue` before the engine counts as not answering. */
export const QUEUE_ASK_MS = 5_000;
/** How long one step may stay silent while the engine still lists its prompt, before the run is cancelled and failed. */
export const STALL_MS = 600_000;

/** What the silence of a running prompt is judged by. */
export interface SilenceRules {
  readonly port: number;
  readonly promptId: string;
  readonly tracker: RunTracker;
  /** The silence that makes the run ask the engine. */
  readonly silenceMs: number;
  /** The silence, with the prompt still listed, that fails the run as stalled. */
  readonly stallMs: number;
  /** The timeout of the ask. */
  readonly askMs: number;
}

/**
 * The watchdog of a running prompt. After `silenceMs` with no word it asks `GET /queue`: a prompt the engine still lists is
 * working, so the run waits and asks again after each further silence; an engine that does not answer or does not list it fails
 * the run `silent`; one listed but quiet for `stallMs` is cancelled as an abort does and fails `stalled`. Any word resets both.
 * Same shape as {@link makeWatchdog}: `arm` after the submit, `touch` at every word, `stop` at the end.
 */
export const makeRunWatchdog = (rules: SilenceRules): Watchdog => {
  const { port, promptId, tracker, silenceMs, stallMs, askMs } = rules;
  let words = 0;
  let lastWord = performance.now();
  let stopped = false;
  const end = (error: AppError): void => {
    tracker.fail(error);
    void cancelPrompt(port, promptId, tracker); // best effort; the run has ended already
  };
  const judge = async (): Promise<void> => {
    const seen = words;
    const listing = await comfyGetWithin(port, '/queue', askMs).catch(() => undefined);
    if (stopped || tracker.settled() || words !== seen) {
      return; // ended, or a word came while asking: its touch has restarted the countdown
    }
    if (queueHolds(listing?.body, promptId) !== true) {
      end(engineSilent(Math.round(silenceMs / 1000)));
    } else if (performance.now() - lastWord >= stallMs) {
      end(engineStalled(performance.now() - lastWord));
    } else {
      dog.touch(); // listed and within the bound: ask again after another silence
    }
  };
  const dog = makeWatchdog(silenceMs, () => {
    void judge();
  });
  const heard = (): void => {
    words += 1;
    lastWord = performance.now();
  };
  return {
    arm: () => {
      heard();
      dog.arm();
    },
    touch: () => {
      heard();
      dog.touch();
    },
    stop: () => {
      stopped = true;
      dog.stop();
    },
  };
};

/** Calls `onSilence` when `touch` is not called again within `ms` after `arm`. */
const makeWatchdog = (ms: number, onSilence: () => void): Watchdog => {
  let timer: NodeJS.Timeout | undefined;
  let armed = false;
  const restart = (): void => {
    clearTimeout(timer);
    timer = setTimeout(onSilence, ms);
  };
  return {
    arm: () => {
      armed = true;
      restart();
    },
    touch: () => {
      if (armed) {
        restart();
      }
    },
    stop: () => {
      armed = false;
      clearTimeout(timer);
    },
  };
};
