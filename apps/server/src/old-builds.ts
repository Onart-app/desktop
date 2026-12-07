import type { BuildLeft, EventBus } from '@onart/core';
import type { StudioEvent } from '@onart/contracts';
import type { Logger } from 'pino';

/** The previous build of an engine that goes once the new one has started well. */
export interface PreviousBuild {
  readonly engine: 'comfy' | 'llama';
  /** The folder of the previous build. */
  readonly folder: string;
  /** Whether the build that just reported `ready` is the new one (ComfyUI's home in force is read at that moment). */
  readonly newIsInForce: () => boolean;
}

/** What the studio hands the engines' updates to remove the build they replaced. */
export interface OldBuilds {
  /**
   * Bound by the disk usage when it is built: removes one build folder through the removal act (it refuses a build in use, one being
   * made or one that is not ours). Absent, nothing is removed.
   */
  remove: ((folder: string) => Promise<BuildLeft>) | undefined;
  /**
   * Arms the removal of `previous`: on the engine's first `ready` while the new build is in force it goes, through the act; a start
   * that fails disarms it (the start sweep takes the build later). Nothing starts by itself: the new build runs when a job or a call
   * starts it, whenever that is.
   */
  afterReady(previous: PreviousBuild): void;
}

/** The engine and the state an event reports, for the two engines' status events. */
const stateOf = (event: StudioEvent): { engine: 'comfy' | 'llama'; state: string } | undefined => {
  if (event.type === 'engine.status' && event.data.kind === 'comfy') {
    return { engine: 'comfy', state: event.data.state };
  }
  return event.type === 'llm.server' ? { engine: 'llama', state: event.data.state } : undefined;
};

/**
 * The one-shot removal of the previous engine builds: one listener on the bus, there only while a removal waits. A removal that
 * fails is logged at `warn` and left to the next start's sweep.
 */
export const makeOldBuilds = (bus: EventBus, studioLog: Logger): OldBuilds => {
  const log = studioLog.child({ module: 'engine' });
  const waiting = new Set<PreviousBuild>();
  let listening: (() => void) | undefined;
  const removeOne = async (previous: PreviousBuild): Promise<void> => {
    try {
      const kept = await builds.remove?.(previous.folder);
      if (kept !== undefined) {
        log.info({ folder: previous.folder, kept }, 'the previous engine build was removed');
      }
    } catch (error) {
      log.warn({ err: error, folder: previous.folder }, 'the previous engine build stays');
    }
  };
  const heard = (event: StudioEvent): void => {
    const seen = stateOf(event);
    for (const previous of [...waiting]) {
      if (previous.engine !== seen?.engine) continue;
      if (seen.state === 'ready' && previous.newIsInForce()) {
        waiting.delete(previous);
        void removeOne(previous);
      } else if (seen.state === 'failed') {
        waiting.delete(previous);
      }
    }
    if (waiting.size === 0) {
      listening?.();
      listening = undefined;
    }
  };
  const builds: OldBuilds = {
    remove: undefined,
    afterReady: (previous) => {
      waiting.add(previous);
      listening ??= bus.subscribe(heard);
    },
  };
  return builds;
};
