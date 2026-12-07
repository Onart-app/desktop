import { AppError, DOOR_REFUSAL } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';

import type { GenerationRequest, ModelAdapter, ProjectId } from '@onart/contracts';

/** Who is asking, as the door knows it (not as the request claims): an agent may not spend with the user's switch off. */
export interface SubmitCaller {
  readonly agent: boolean;
}

/** What the refusal reads: whether a project is the anonymous session's, and the user's switch for agents (`cloud.agentsMaySpend`). */
export interface CloudRefusalDeps {
  /** Absent: no project is the session's. */
  isSessionProject?: ((projectId: ProjectId) => boolean) | undefined;
  /** Read at every submit. Absent: an agent never may. */
  agentsMaySpend?: (() => boolean) | undefined;
}

/**
 * Refuses a remote model's request that may not spend, before anything is stored (the key's own refusal, `provider-key-missing`,
 * is the engine's suspension, raised just before this). In this order: the project is the anonymous session's (its prompt and
 * pictures must never leave the PC), then an agent asks while the user's switch for agents is off. An agent is the author the
 * request names or the caller the door knows: a request may claim to be the user's, the door's word is not the request's. A local
 * model passes.
 * @throws {AppError} `CONFLICT` (`cloud-not-for-session`, the user's own call) or `FORBIDDEN` (`agent-cannot-spend`) with the typed
 * `reason`; `NOT_FOUND` as for an unknown project when an agent names the session's.
 */
export const refuseCloud = (
  deps: CloudRefusalDeps,
  request: GenerationRequest,
  adapter: ModelAdapter,
  caller: SubmitCaller | undefined,
): void => {
  const { remote } = adapter.manifest;
  if (remote === undefined) {
    return;
  }
  const details = { model: request.model, provider: remote.provider };
  const byAgent = (request.author ?? 'user') !== 'user' || caller?.agent === true;
  if (deps.isSessionProject?.(request.projectId) === true) {
    // an agent is told what it is told of a project that does not exist: nothing names the session
    throw byAgent
      ? new AppError('NOT_FOUND', `No project ${request.projectId}`, {
          details: { id: request.projectId },
        })
      : conflictRefusal(
          DOOR_REFUSAL.cloudNotForSession,
          `${adapter.manifest.label} runs on ${remote.provider}'s servers: nothing of the anonymous session leaves this PC`,
          details,
        );
  }
  if (byAgent && deps.agentsMaySpend?.() !== true) {
    throw new AppError(
      'FORBIDDEN',
      `${adapter.manifest.label} costs money: an agent may use it only after the user allows it in the settings`,
      { details: { ...details, reason: DOOR_REFUSAL.agentCannotSpend } },
    );
  }
};
