import { AppError, DOOR_REFUSAL } from '@onart/contracts';

import type { EngineEntry, EngineRegistry } from './ports.ts';

/** What an agent does about each refusal of an engine out of use. */
const ENGINE_HINTS = {
  [DOOR_REFUSAL.engineMissing]:
    'The local engine is not installed: it is installed from the engine step of the first run or the Onart settings, not by an agent.',
  [DOOR_REFUSAL.engineInstalling]:
    'The engine is being installed or synced: wait for it to end, then call again.',
  [DOOR_REFUSAL.providerKeyMissing]:
    "The provider's key is not stored: the user stores it in the settings (the cloud section), not an agent.",
} as const;

/**
 * Refuses an engine that is out of use (`EngineEntry.suspended`: an install or sync is rewriting it, or it is not installed
 * and a stand-in holds its place): the one place that words the refusal, for a submit, a load and a start alike. Nothing
 * happens for an engine in use, or one that is not set up (the caller judges that).
 * @throws {AppError} `ENGINE_UNAVAILABLE` with the words in the message and `details` as the caller gives them, plus the
 * typed `reason` (`DOOR_REFUSAL`) and a `hint`.
 */
export const assertEngineInUse = (
  entry: Pick<EngineEntry, 'suspended' | 'suspendedReason'> | undefined,
  details: Readonly<Record<string, unknown>>,
): void => {
  if (entry?.suspended !== undefined) {
    const reason = entry.suspendedReason ?? DOOR_REFUSAL.engineInstalling;
    throw new AppError('ENGINE_UNAVAILABLE', entry.suspended, {
      details: { ...details, reason, hint: ENGINE_HINTS[reason] },
    });
  }
};

/**
 * Builds the engine registry from its entries.
 * @throws {Error} when two entries share a kind: a wiring bug.
 */
export const makeEngineRegistry = (entries: readonly EngineEntry[]): EngineRegistry => {
  const byKind = new Map<string, EngineEntry>();
  for (const entry of entries) {
    if (byKind.has(entry.engine.kind)) {
      throw new Error(`two engines of kind "${entry.engine.kind}" are registered`);
    }
    byKind.set(entry.engine.kind, entry);
  }
  return { get: (kind) => byKind.get(kind), all: () => [...byKind.values()] };
};
