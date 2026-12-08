import type { LlmResolved } from './llm-catalog.ts';
import type { Desired } from './llm-desired.ts';
import type { LlmRuntimeDeps } from './llm-runtime-types.ts';
import type { LlmSupervisor } from './llm-supervisor.ts';
import type { LlmTarget } from './llm-target.ts';
import type { LlmTask, MemoryCause } from '@onart/contracts';

// The state the runtime's functions share: the context of `makeLlmRuntime` and the lease of a queued `load`. Types only,
// so `llm-runtime.ts` and `llm-client-settings.ts` read the same shape.

/** Everything the runtime's functions share. */
export interface Context {
  readonly deps: LlmRuntimeDeps;
  readonly supervisor: LlmSupervisor;
  /** The key of the target the server runs, set once a load made it ready: a change that names another one marks it stale. */
  knownKey: string | undefined;
  /** The target the server runs, set with {@link Context.knownKey}: what tells a change that moves it at once from one that marks it stale. */
  knownTarget: LlmTarget | undefined;
  /** The `load` lease that is queued and has not reached its turn; absent when none waits. */
  load: LoadLease | undefined;
  /** The `load` lease whose turn began and which has not finished (its start may be cancelled). */
  loading: LoadLease | undefined;
  wantedModel: string | undefined;
  /** The model the running call resolved: `clientSettings` reads it instead of resolving again. */
  inCall: LlmResolved | undefined;
  /** The calls in their turn, counted from its first step: while any is, an unload, a park and a delete of the model's file refuse. */
  callsInTurn: number;
  /** `no-model` or `no-engine` as the last look found it, for the sync `status()`. */
  staticState: 'no-model' | 'no-engine' | undefined;
  /** The settings name another target than the one running: «Перезавантажити». */
  stale: boolean;
  overlay: { key: string; since: string };
  published: string | undefined;
  cancelDebounce: (() => void) | undefined;
  readonly pending: Set<Promise<void>>;
  /** The memory placed the helper on the CPU (`ram`): the desired device is the CPU, else the GPU. */
  forceCpu: boolean;
  /** Stopped by the studio for a frame: the next call starts it again. */
  parked: boolean;
  /** The act that started the server outside the memory's lane (a call's load): the memory's cause for that change. */
  cause: MemoryCause | undefined;
  /** `stop()` ran: a settings evaluation that is still running does nothing more (the studio is closing). */
  stopped: boolean;
}

/** One queued `load` lease: what a change that lands while it waits may still widen, and what its turn decided. */
export interface LoadLease {
  readonly id: LlmTask['id'];
  /** A restart was asked while the lease waited: it must start the server afresh. */
  force: boolean;
  /** Its turn began (`need` was called): a later change queues a lease of its own instead of merging. */
  turned: boolean;
  /** What the settings said at its turn; `runLoad` starts exactly this, so a turn reads the settings once. */
  desired: Desired | undefined;
  /** Aborted by `cancelLoad` or `unload`: a waiting lease then ends at its turn, a starting one ends its process. */
  readonly abort: AbortController;
  /** Settles with the lease: resolves when the server is ready, rejects with its refusal. */
  done: Promise<void>;
}
