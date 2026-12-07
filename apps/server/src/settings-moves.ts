import { AppError } from '@onart/contracts';

import type { StudioConfig } from './config.ts';
import type { EngineFlagFacts } from './settings-engine.ts';
import type { ConfigPatch } from './settings-change.ts';
import type { Logger } from 'pino';

/** The listener's side of the network section: what a change of the port and a turn of access on move. */
export interface NetworkHooks {
  /** The port the studio holds now. */
  port: () => number;
  /** Moves the listeners to `port`; a port another program holds rejects with `CONFLICT` and nothing moves. */
  movePort: (port: number) => Promise<void>;
  /** Access was turned on: the network the PC is on is known from now on, and the notice of a closed access ends. */
  accessOn: () => Promise<void>;
}

/** The engine slot's side of `paths.engine`. */
export interface EngineHooks {
  /** Why the engine cannot move now (a job runs or waits), or undefined. */
  busy: () => string | undefined;
  /** The engine folder changed: the engines stop and the slot reads the install of the new folder. */
  changed: () => Promise<void>;
  /** The slot's side of `engine.flags`; absent in a store used without a slot (the flags are then only stored). */
  flags?: EngineFlagHooks | undefined;
}

/** The engine slot's side of `engine.flags`: what its parser lists and what it was started with, and the act of a change. */
export interface EngineFlagHooks extends EngineFlagFacts {
  /** The stored flags changed: an engine that holds no model is stopped, so the next job starts it with them; one that holds models is left (a setting unloads nothing). */
  readonly changed: () => Promise<void>;
}

/**
 * Whether a change names a memory ceiling that moves the flags the running engine was started with: a ceiling set to what it was,
 * or one the flags do not show (at or above the PC's total), leaves the engine running.
 */
const capsMoved = (patch: ConfigPatch, flags: EngineFlagHooks | undefined): boolean =>
  (patch.memory?.ramCapMb !== undefined || patch.memory?.vramCapMb !== undefined) &&
  flags?.memoryPending?.() === true;

/** How many earlier engine homes are kept for an undo to restore exactly (far beyond any real run's moves). */
const HELD_ENGINE_HOMES = 32;

/**
 * What a change asks of the listeners and the engine slot, through hooks bound once they exist (a settings store used alone,
 * and a studio started with `--port`, has none: the change is then only stored). The store calls them in the order of a change:
 * `refuseBusy` and `movePort` before the file is written, `undoPort` when the write fails, `accessOn` and `engineChanged` once
 * the change is in force.
 */
export const makeMoves = (engineHome: (config: StudioConfig) => string, log?: Logger) => {
  let net: NetworkHooks | undefined;
  let engine: EngineHooks | undefined;
  // the engine homes the config named before the one in force, newest last, in memory only
  let held: readonly string[] = [];
  return {
    /** The homes `paths.engine` named before the one in force, this run: what an undo of the engine folder puts back as it is. */
    engineHomesHeld: (): readonly string[] => held,
    bindNetwork: (hooks: NetworkHooks): void => {
      net = hooks;
    },
    bindEngine: (hooks: EngineHooks): void => {
      engine = hooks;
    },
    /**
     * Refuses an engine folder change while a job runs or waits (the slot swaps the engine, which must be idle); a change let through
     * notes the home it leaves ({@link engineHomesHeld}; a write that fails after leaves the home in force there, which changes nothing).
     * @returns whether the engine folder moves
     * @throws AppError `CONFLICT` (`details { key: 'paths.engine', reason: 'busy' }`)
     */
    refuseBusy: (current: StudioConfig, next: StudioConfig): boolean => {
      const moved = engineHome(next) !== engineHome(current);
      const reason = moved ? engine?.busy() : undefined;
      if (reason !== undefined) {
        throw new AppError('CONFLICT', reason, {
          details: { key: 'paths.engine', reason: 'busy' },
        });
      }
      if (moved) {
        held = [...held, engineHome(current)].slice(-HELD_ENGINE_HOMES);
      }
      return moved;
    },
    /** Moves the listeners when the change names another port than the one held. @returns the port they left, or undefined when they stay. */
    movePort: async (patch: ConfigPatch, next: StudioConfig): Promise<number | undefined> => {
      const from = net?.port();
      if (net === undefined || patch.network?.port === undefined || from === next.ports.server) {
        return undefined;
      }
      await net.movePort(next.ports.server);
      return from;
    },
    /**
     * The write failed after the listeners moved: they go back, so what runs is what is stored. A listener that cannot go back
     * (the old port may be taken meanwhile) is logged; the write's own error is the one to report.
     */
    undoPort: async (movedFrom: number | undefined): Promise<void> => {
      if (movedFrom !== undefined) {
        await net?.movePort(movedFrom).catch((error: unknown) => {
          log?.error(
            { err: error, port: movedFrom },
            'the listeners could not go back to their port',
          );
        });
      }
    },
    accessOn: async (): Promise<void> => {
      await net?.accessOn();
    },
    engineChanged: async (): Promise<void> => {
      await engine?.changed();
    },
    /** The slot's facts of the engine flags; none are known without a slot. */
    flagFacts: (): EngineFlagFacts => ({
      known: () => engine?.flags?.known(),
      started: () => engine?.flags?.started() ?? null,
      memoryPending: () => engine?.flags?.memoryPending?.() ?? false,
    }),
    /**
     * A change that names `engine.flags`, or a memory ceiling that moves the flags the engine starts with, tells the slot, which stops an engine that holds no model at the lane's next turn. The caller
     * never waits for it: the answer must not stand behind a job or a helper call. Answers when the act is over (never rejecting: a
     * failure is logged) and whether there was one, so the caller can say what the engine now runs on.
     */
    flagsChanged: async (patch: ConfigPatch): Promise<boolean> => {
      const flagsNamed = patch.engine?.flags !== undefined || capsMoved(patch, engine?.flags);
      if (!flagsNamed || engine?.flags === undefined) {
        return false;
      }
      try {
        await engine.flags.changed();
      } catch (error) {
        log?.error({ err: error }, 'the engine could not take its new start flags');
      }
      return true;
    },
  };
};
