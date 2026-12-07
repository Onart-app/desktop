import { AppError } from '@onart/contracts';

import type { EventType, StudioEvent, WorkspaceId } from '@onart/contracts';

/** How many events the store keeps for resuming clients. */
export const EVENT_RETENTION = 10_000;

/** The event of one `type`, with its `data` typed. */
type EventOf<T extends EventType> = Extract<StudioEvent, { type: T }>;

/**
 * What a publisher hands the bus: the type and its data; the bus stamps `id` and `at`. `workspaceId` is set by the publisher
 * only when the bus cannot work it out from the data (a project that is gone when its deletion is announced); otherwise the
 * stored bus derives it from the project the data names.
 */
export type EventDraft = {
  [T in EventType]: { type: T; data: EventOf<T>['data']; workspaceId?: WorkspaceId | undefined };
}[EventType];

/**
 * The envelope `{ id, type, at, workspaceId?, data }` of a draft, once the bus gave it an id and a time; `workspaceId` is the
 * one the bus settled (the draft's own, else derived), left out when the event belongs to none.
 */
export const toEnvelope = (
  id: number,
  at: string,
  draft: EventDraft,
  workspaceId: WorkspaceId | undefined = draft.workspaceId,
): StudioEvent =>
  ({
    id,
    type: draft.type,
    at,
    ...(workspaceId === undefined ? {} : { workspaceId }),
    data: draft.data,
  }) as StudioEvent;

const DIGITS = /^\d{1,15}$/;

/**
 * Reads the SSE `Last-Event-ID` a client resumes from: absent or empty → undefined (live
 * events only); a non-negative integer → that id (replay what came after it).
 * @throws {AppError} `INVALID_INPUT` for anything else.
 */
export const parseLastEventId = (raw: string | undefined): number | undefined => {
  const value = raw?.trim() ?? '';
  if (value === '') {
    return undefined;
  }
  if (!DIGITS.test(value)) {
    throw new AppError('INVALID_INPUT', `Last-Event-ID must be an event id, got "${value}"`, {
      details: { lastEventId: value },
    });
  }
  return Number(value);
};
