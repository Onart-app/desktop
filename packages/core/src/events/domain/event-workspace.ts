import type { EventDraft } from './event-envelope.ts';
import type {
  FrameId,
  JobId,
  ProjectId,
  QueueStatus,
  ThreadId,
  TurnId,
  WorkspaceId,
} from '@onart/contracts';

/** Where a row lives: the workspace of its project and whether that is the anonymous session. */
export interface EventPlace {
  readonly workspaceId: WorkspaceId;
  readonly anonymous: boolean;
}

/** The lookups that place a row, answered by the store (`undefined` for a row that is gone). */
export interface EventPlaces {
  project(id: ProjectId): EventPlace | undefined;
  thread(id: ThreadId): EventPlace | undefined;
  frame(id: FrameId): EventPlace | undefined;
  job(id: JobId): EventPlace | undefined;
  turn(id: TurnId): EventPlace | undefined;
}

/** What a queue status names, placed: its running job, its turns and, for a helper call, its project. */
const queuePlaces = (data: QueueStatus, places: EventPlaces) => [
  ...(data.running === null ? [] : [places.job(data.running)]),
  ...data.turns.map((turn) => places.turn(turn.turnId)),
  ...data.llm.flatMap((task) =>
    task.projectId === undefined ? [] : [places.project(task.projectId)],
  ),
];

/** The project an event's data names, placed (`undefined` when that project is gone); `other` for an event that names another kind of row. */
const projectPlace = (draft: EventDraft, places: EventPlaces): EventPlace | undefined | 'other' => {
  switch (draft.type) {
    case 'job.updated':
    case 'frame.created':
    case 'frame.mainChanged':
    case 'frames.reordered':
    case 'turn.created':
    case 'turn.updated':
    case 'thread.created':
      return places.project(draft.data.projectId);
    case 'project.created':
    case 'project.updated':
      return places.project(draft.data.id);
    default:
      return 'other';
  }
};

/** The rows an event's data names, placed. */
const placesOf = (draft: EventDraft, places: EventPlaces): (EventPlace | undefined)[] => {
  const project = projectPlace(draft, places);
  if (project !== 'other') {
    return [project];
  }
  switch (draft.type) {
    case 'frame.updated':
      return draft.data.ids.map((id) => places.frame(id));
    case 'pick.changed':
      return [places.thread(draft.data.threadId)];
    case 'queue.status':
      return queuePlaces(draft.data, places);
    default:
      return [];
  }
};

/**
 * Whether an event may be stored. A `memory.changed` never is: it carries the whole status, a resuming client reads
 * `memory.status` instead, and a row placed only by a job's use put a session's loads into `studio.db`. A `queue.status` that names
 * a helper call's project, a running job or a turn no store places is heard but never kept: such a row outlived its project
 * or came after it (a tab still in a session that ended, a job still running when the purge's wait was over), its ids are
 * the session's, and placeless the status would stay in `studio.db`. The same «gone means denied» as the agents' stream.
 */
export const eventStorable = (draft: EventDraft, places: EventPlaces): boolean =>
  draft.type !== 'memory.changed' &&
  (draft.type !== 'queue.status' ||
    (draft.data.llm.every(
      (task) => task.projectId === undefined || places.project(task.projectId) !== undefined,
    ) &&
      (draft.data.running === null || places.job(draft.data.running) !== undefined) &&
      draft.data.turns.every((turn) => places.turn(turn.turnId) !== undefined)));

/**
 * Settles which workspace an event belongs to, from the project, frame, thread, job or turn its data names:
 * `undefined` for a studio-wide event. An event naming rows in several workspaces (a `frame.updated` of a move out of the
 * session, a `queue.status` with a session job beside a normal one) belongs to the anonymous one, so it reaches the user's
 * clients only. A draft that names its `workspaceId` keeps it (the project is gone when its deletion is announced).
 */
export const eventWorkspaceOf = (
  draft: EventDraft,
  places: EventPlaces,
): WorkspaceId | undefined => {
  if (draft.workspaceId !== undefined) {
    return draft.workspaceId;
  }
  const placed = placesOf(draft, places).filter((one) => one !== undefined);
  return (placed.find((one) => one.anonymous) ?? placed[0])?.workspaceId;
};
