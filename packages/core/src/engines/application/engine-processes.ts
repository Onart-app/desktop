import { AppError } from '@onart/contracts';

import { enginePortCandidates } from '../domain/engine-lifecycle.ts';
import { isOwnEngineProcess } from '../domain/engine-identity.ts';

import type { ProcessFacts, ProcessInfo, Sleep } from '../../processes/index.ts';
import type { EngineIdentity } from '../domain/engine-identity.ts';
import type { EngineRecordStore } from './ports.ts';

/** What the process helpers need: the process table, who we are, a sleep. */
export interface ProcessDeps {
  readonly info: ProcessInfo;
  readonly identity: EngineIdentity;
  readonly sleep: Sleep;
}

const PORT_FREE_TRIES = 20;
const PORT_FREE_POLL_MS = 250;

/**
 * Ends an engine of ours found running without us (a stale one from an earlier server):
 * its own descendants deepest first, then it, then its launcher parent when that is ours
 * too. Each kill re-checks the facts, and only processes that pass `isOwnEngineProcess` are
 * touched — a foreign child or parent never is.
 */
export const reapOwnEngine = async (deps: ProcessDeps, root: ProcessFacts): Promise<void> => {
  const tree = await deps.info.tree(root.pid);
  const parent = await deps.info.describe(root.parentPid);
  const own = tree.filter((facts) => isOwnEngineProcess(facts, deps.identity)).reverse();
  if (parent !== undefined && isOwnEngineProcess(parent, deps.identity)) {
    own.push(parent);
  }
  for (const facts of own) {
    await deps.info.terminate(facts);
  }
};

/**
 * Ends the processes the record names, if they still are those processes (same PID, start
 * time and exe — `terminate` checks), then clears the record. A crashed server leaves one
 * behind; the watchdog normally has ended the engine already, so this is the safety net. Not the processes module's
 * `reapRecordedProcess`: an engine record names two PIDs, and a kill or a read that fails throws, so the start fails with it
 * instead of remembering a stuck process (the next start reaps by the same record).
 */
export const reapEngineRecord = async (
  deps: ProcessDeps,
  records: EngineRecordStore,
): Promise<void> => {
  const record = await records.read();
  if (record === undefined) {
    return;
  }
  await deps.info.terminate(record.interpreter);
  await deps.info.terminate(record.launcher);
  await records.clear();
};

const waitPortFree = async (deps: ProcessDeps, port: number): Promise<boolean> => {
  for (let attempt = 0; attempt < PORT_FREE_TRIES; attempt += 1) {
    if ((await deps.info.portOwner(port)) === undefined) {
      return true;
    }
    await deps.sleep(PORT_FREE_POLL_MS);
  }
  return false;
};

/**
 * Picks the engine port: the first candidate nobody listens on. A stale engine of
 * ours on a port is ended and the port reused; a foreign owner is never touched — the next
 * port is tried. Throws `ENGINE_UNAVAILABLE` when every candidate is taken.
 */
export const claimEnginePort = async (deps: ProcessDeps, firstPort: number): Promise<number> => {
  const candidates = enginePortCandidates(firstPort);
  for (const port of candidates) {
    const owner = await deps.info.portOwner(port);
    if (owner === undefined) {
      return port;
    }
    if (owner.facts !== undefined && isOwnEngineProcess(owner.facts, deps.identity)) {
      await reapOwnEngine(deps, owner.facts);
      if (await waitPortFree(deps, port)) {
        return port;
      }
    }
  }
  const range = `${String(candidates[0] ?? firstPort)}–${String(candidates.at(-1) ?? firstPort)}`;
  throw new AppError(
    'ENGINE_UNAVAILABLE',
    `every engine port ${range} is held by another program; the studio does not touch them`,
    { details: { ports: candidates } },
  );
};
