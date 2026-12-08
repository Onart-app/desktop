import { setTimeout as delay } from 'node:timers/promises';

import { PROCESS_STOP_MS, stopWithin } from './stop-budget.ts';

import type { WiredLlm } from './llm-runtime.ts';
import type { MemoryRoutes } from './memory-side.ts';
import type { WiredMcp } from './mcp-runtime.ts';
import type { WiredLoras } from './loras.ts';
import type { ModelServices } from './model-services.ts';
import type { WiredStorage } from './storage.ts';
import type { WiredUpdate } from './update.ts';
import type { WorkSide } from './work-side.ts';
import type { ProcessMemoryReader } from '@onart/infra';
import type { Logger } from 'pino';

/**
 * How long shutdown waits for the aborted job before it stops the engines anyway — the
 * engine's stop ends that job too. ComfyEngine alone may wait 30 s for a cancel, and with the
 * supervisor's stop (≤ ~21 s with its kills) that would outlast the launcher's 45 s grace.
 */
const ABORT_WAIT_MS = 5_000;
/** How long shutdown then waits for that job to settle (its row written) before the DB closes. */
const SETTLE_WAIT_MS = 2_000;

/** Resolves when `work` does or after `ms`, whichever comes first; the timer holds no process open. */
const within = (work: Promise<void>, ms: number): Promise<void> =>
  Promise.race([work, delay(ms, undefined, { ref: false })]);

/**
 * Stops the work before the database closes: the scheduler cancels what waits and
 * aborts what runs, then every engine stops (ComfyUI: stdin closed, the process exits), then a
 * LoRA hash still running is awaited, and last the anonymous session is purged. Bounded so the
 * whole shutdown fits the launcher's 45 s grace (the sum is in the launcher's `STOP_GRACE_MS` comment).
 */
export const makeStopWork =
  ({
    side,
    loras,
    modelServices,
    llm,
    mcp,
    memory,
    processes,
    purge,
    storage,
    update,
    log,
  }: {
    side: Pick<WorkSide, 'scheduler' | 'setup'>;
    loras: WiredLoras;
    modelServices: ModelServices;
    llm: WiredLlm;
    mcp: WiredMcp;
    memory: Pick<MemoryRoutes, 'settled'>;
    /** The process reader: ended first, it needs nothing the rest of the stop does (its PowerShell leaves with its stdin). */
    processes: Pick<ProcessMemoryReader, 'stop'>;
    /** The anonymous session's purge, its failure logged (`purgeSession`): run last, while the database is still open. */
    purge: () => Promise<void>;
    /** The disk usage: its count and its daily check end before the work does, while the database is still open. */
    storage: Pick<WiredStorage, 'stop'>;
    /** The release check: its daily timer ends and a check that runs is awaited, before the studio stops. */
    update: Pick<WiredUpdate, 'stop'>;
    log: Logger;
  }) =>
  async (): Promise<void> => {
    const { scheduler, setup } = side;
    processes.stop();
    modelServices.deletion.stop();
    await within(update.stop(), SETTLE_WAIT_MS); // a check of the release repository ends at its answer or its own time limit
    await within(storage.stop(), SETTLE_WAIT_MS); // a walk stops at its next folder, a check at its next purge
    await within(modelServices.folders.stop(), SETTLE_WAIT_MS); // a weighing of a folder stops at its next entry
    // A gallery move holds the queue: it ends (its copy aborted, the old folder untouched) before the scheduler stops.
    await within(modelServices.galleryMove.stop(), ABORT_WAIT_MS);
    await within(modelServices.folderMove.stop(), ABORT_WAIT_MS); // the same for the models and engine folders: the journal resumes it
    const drained = scheduler.stop();
    // A running install (its own child tree) and the model downloads (a `.part` stays) are aborted
    // alongside the queue, inside the same budget: the launcher's grace needs no more time for them.
    await Promise.all([
      within(drained, ABORT_WAIT_MS),
      within(modelServices.environment.stop(), ABORT_WAIT_MS),
      within(memory.settled(), ABORT_WAIT_MS), // the start's read of the environment tells the memory, which publishes
      within(modelServices.modelFiles.stop(), ABORT_WAIT_MS),
      within(modelServices.loraHub.stop(), ABORT_WAIT_MS),
      within(modelServices.llmHub.stop(), ABORT_WAIT_MS),
      within(modelServices.helperHub.stop(), ABORT_WAIT_MS),
      within(modelServices.actDownloads.stop(), ABORT_WAIT_MS),
      within(modelServices.diffusionHub.stop(), ABORT_WAIT_MS),
    ]);
    // The scheduler's leases are aborted above (`scheduler.stop()`): only now may the runtime's stop run, or it would wait
    // for a running start (30 s + 10 s per GB) past the launcher's grace. It ends the llama-server in parallel with the engines.
    const stops = await stopWithin(
      [
        ...setup.registry.all().map((entry) => entry.engine.stop()),
        llm.runtime.stop(),
        // the MCP server: its stdin is closed, then a verified kill (≤ 7 s, inside the engines' budget)
        mcp.supervisor.stop(),
      ],
      PROCESS_STOP_MS,
    );
    for (const failure of stops.failures) {
      log.error({ err: failure }, 'an engine did not stop cleanly');
    }
    if (stops.late) {
      // a hung PowerShell call: the studio goes on inside the launcher's grace; the records stay for the next start
      log.error(
        { budgetMs: PROCESS_STOP_MS },
        'engines did not finish stopping in time; their records stay for the next start to reap',
      );
    }
    await within(drained, SETTLE_WAIT_MS);
    await within(loras.catalog.stop(), SETTLE_WAIT_MS);
    await within(llm.runtime.settled(), SETTLE_WAIT_MS);
    await within(mcp.settled, SETTLE_WAIT_MS);
    await within(llm.catalog.stop(), SETTLE_WAIT_MS);
    // the anonymous session goes without a question: the engines are down, so its jobs' engine files go by path
    await purge();
  };
