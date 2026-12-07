import { AppError, SHELL_CLIENT_NAME } from '@onart/contracts';

import { actorOf, callerIn, seesNormalOnly, sideIn } from '../http/remote-guard.ts';
import { refusalFor, withheldOf } from '../side-view.ts';

import type { AnonymousScope } from '../anonymous-scope.ts';
import type { MemoryRoutes } from '../memory-side.ts';
import type {
  ApiContract,
  EngineKind,
  HardwareInput,
  HardwareReport,
  Health,
  ShutdownInput,
  ShutdownResult,
  SwitchDataFolderInput,
  SwitchDataFolderResult,
} from '@onart/contracts';
import type { GetSystemStatus } from '@onart/core';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the `system` handlers call. */
interface SystemRoutes {
  health: () => Health;
  getSystemStatus: GetSystemStatus;
  /** What this PC runs locally: the last read, or a fresh one with `refresh` (`system.hardware`). */
  readHardware: (input: HardwareInput) => Promise<HardwareReport>;
  /** `status.queue` is the queue as the caller's side reads it; an agent's has nothing of the session. */
  scope: Pick<AnonymousScope, 'viewFor'>;
  /** Refused with `CONFLICT` (`anonymous`) while the anonymous session lives, unless forced. */
  shutdown: (input: ShutdownInput) => ShutdownResult | Promise<ShutdownResult>;
  /** The studio serves another data folder in this process; refused while it is at work, the old folder back when the new one does not open. */
  switchDataFolder: (input: SwitchDataFolderInput) => Promise<SwitchDataFolderResult>;
  /** `system.free` and `system.load` are the memory's aliases. */
  memory: MemoryRoutes;
  /** Stops every engine that is up, whoever started it (`system.stopEngine`). */
  stopEngines: () => Promise<readonly EngineKind[]>;
  /** Starts the GPU engines with no job (`system.startEngine`). */
  startEngines: () => Promise<readonly EngineKind[]>;
}

/**
 * What an agent is told when a stop is refused: the session's refusal (`CONFLICT`, `anonymous`) reads as unsaved work, so an
 * agent learns that the stop would lose something the user has open, never what kind it is.
 */
const unsavedForAgent = (error: unknown): unknown =>
  error instanceof AppError && error.code === 'CONFLICT' && error.details?.reason === 'anonymous'
    ? new AppError(
        'CONFLICT',
        'The user has unsaved work open in the studio: ask the user to close it before the studio is stopped',
        { details: { reason: 'unsaved' } },
      )
    : error;

/**
 * Runs a memory alias (`system.free`, `system.load`) as the caller's side may read it: what the other side used last is
 * read before the act, and the answer and a refusal name none of it.
 */
const onSide = async <T>(
  deps: SystemRoutes,
  context: unknown,
  act: (withheld: ReturnType<typeof withheldOf>) => Promise<T>,
): Promise<T> => {
  const view = deps.scope.viewFor(sideIn(context), seesNormalOnly(context));
  // an agent's kind of read: it chooses nothing, so the user's chosen set stays
  const withheld = withheldOf(view, await deps.memory.status({}, false));
  try {
    return await act(withheld);
  } catch (error) {
    throw refusalFor(error, withheld);
  }
};

/** The handlers of the `system` group: each only calls a use case. */
export const systemRouter = (os: Implementer, deps: SystemRoutes) => ({
  system: {
    health: os.system.health.handler(() => deps.health()),
    status: os.system.status.handler(async ({ context }) => {
      const status = await deps.getSystemStatus();
      return {
        ...status,
        queue: deps.scope.viewFor(sideIn(context), seesNormalOnly(context)).queue(status.queue),
      };
    }),
    hardware: os.system.hardware.handler(({ input }) => deps.readHardware(input)),
    shutdown: os.system.shutdown.handler(async ({ input, context }) => {
      try {
        return await deps.shutdown(input);
      } catch (error) {
        throw seesNormalOnly(context) ? unsavedForAgent(error) : error;
      }
    }),
    // the shell's window alone: the SPA, an agent and another device are all refused (the switch stops the studio's work and swaps its folder)
    switchDataFolder: os.system.switchDataFolder.handler(({ input, context }) => {
      if (callerIn(context).client !== SHELL_CLIENT_NAME) {
        throw new AppError(
          'FORBIDDEN',
          'system.switchDataFolder is called by the app’s window only',
        );
      }
      return deps.switchDataFolder(input);
    }),
    free: os.system.free.handler(({ context }) =>
      onSide(deps, context, async (withheld) => ({
        freed: (await deps.memory.freeModels(actorOf(context))).filter(
          (model) => !withheld.models.has(model),
        ),
      })),
    ),
    stopEngine: os.system.stopEngine.handler(async () => ({
      stopped: [...(await deps.stopEngines())],
    })),
    startEngine: os.system.startEngine.handler(async () => ({
      started: [...(await deps.startEngines())],
    })),
    // `system.load` names the model (the guess is gone): `onart load <model>` says which.
    load: os.system.load.handler(({ input, context }) => {
      if (input.model === undefined) {
        throw new AppError('INVALID_INPUT', 'Name the model to load (onart load <model>)');
      }
      const { model } = input;
      return onSide(deps, context, () => deps.memory.loadModel(model, actorOf(context)));
    }),
  },
});
