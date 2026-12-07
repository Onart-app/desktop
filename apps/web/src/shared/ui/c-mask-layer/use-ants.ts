import { ref } from 'vue';

import type { Ref } from 'vue';

/** How long a trace may wait for the browser to be idle, in ms: a run of undos in that time traces once. */
export const ANTS_IDLE_MS = 100;
/** A full trace that takes longer than this, in ms, doubles the sampling step of the next ones. */
export const ANTS_BUDGET_MS = 40;

/** The coarsest sampling a slow trace falls back to, in px. */
const MAX_STEP = 4;

/** Runs `run` when the browser is idle, at the latest after `ANTS_IDLE_MS`; answers the function that calls it off. */
function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout: ANTS_IDLE_MS });
    return () => {
      cancelIdleCallback(id);
    };
  }
  const id = window.setTimeout(run, ANTS_IDLE_MS);
  return () => {
    window.clearTimeout(id);
  };
}

/** What the ants follow: how to trace the painted area at a sampling step, and whether a stroke is being drawn. */
interface AntsSource {
  trace: () => ((step: number) => string) | undefined;
  drawing: () => boolean;
}

/**
 * The marching ants' outline of the painted area: `path` is its SVG path data in frame px. `soon()` (a step was committed) traces once
 * the browser is idle, however many steps came before it; never during a stroke, whose end asks again. A trace that overruns
 * `ANTS_BUDGET_MS` makes the following ones coarser (twice the step, to every fourth pixel), so a slow device keeps its frames. `reset()` empties the
 * outline (a new mask); `stop()` calls off what waits. `hidden` is on from `hold()` (a stroke was pressed) until the trace after the stroke
 * lands, so the outline of before the stroke never shows; `release()` (the stroke ended) lifts it only where no trace is on its way (a stroke
 * called off draws no step).
 */
export function useAnts(source: AntsSource): {
  path: Readonly<Ref<string>>;
  hidden: Readonly<Ref<boolean>>;
  hold: () => void;
  release: () => void;
  soon: () => void;
  reset: () => void;
  stop: () => void;
} {
  const path = ref('');
  const hidden = ref(false);
  let step = 1;
  let calloff: (() => void) | undefined;

  function stop(): void {
    calloff?.();
    calloff = undefined;
  }

  function trace(): void {
    calloff = undefined;
    const run = source.trace();
    if (run === undefined) {
      hidden.value = false;
      return;
    }
    if (source.drawing()) {
      return;
    }
    const began = performance.now();
    path.value = run(step);
    hidden.value = false;
    if (performance.now() - began > ANTS_BUDGET_MS) {
      step = Math.min(step * 2, MAX_STEP);
    }
  }

  return {
    path,
    hidden,
    hold: () => {
      hidden.value = true;
    },
    release: () => {
      if (calloff === undefined) {
        hidden.value = false;
      }
    },
    soon: () => {
      stop();
      calloff = whenIdle(trace);
    },
    reset: () => {
      stop();
      path.value = '';
      hidden.value = false;
      step = 1;
    },
    stop,
  };
}
