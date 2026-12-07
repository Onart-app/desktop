import { AppError, cardIdOf } from '@onart/contracts';

import { markedFrame, needFrame, refuseInactive } from '../../frames/index.ts';
import { requireProject } from '../../projects/index.ts';
import { requireBoardWorkspace } from './read-board.ts';

import type {
  BoardPlaceInput,
  BoardPlaced,
  BoardPlaceItem,
  BoardUnplaceInput,
  BoardUnplaced,
  CardId,
  Frame,
  FrameId,
  ProjectId,
  WorkspaceId,
} from '@onart/contracts';
import type { EventBus } from '../../events/index.ts';
import type { FrameRepository, MoveFrames } from '../../frames/index.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { BoardRepository, PlaceWrite } from './ports.ts';

/** What placing and unplacing need. */
export interface PlaceBoardDeps {
  boards: BoardRepository;
  frames: FrameRepository;
  projects: Pick<ProjectRepository, 'findById' | 'list'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  /** `frames.move`: a frame dropped on another section moves into its project first, with the move's own refusals. */
  moveFrames: MoveFrames;
  /** Gets `board.changed` after every change. */
  bus: EventBus;
}

/** Answers `board.place`. */
export type PlaceBoard = (input: BoardPlaceInput) => Promise<BoardPlaced>;
/** Answers `board.unplace`. */
export type UnplaceBoard = (input: BoardUnplaceInput) => Promise<BoardUnplaced>;

/** One item of a `board.place` call, checked: where it was, what is written, and the move it needs first. */
interface Planned {
  workspaceId: WorkspaceId;
  was: BoardPlaced['items'][number];
  write: PlaceWrite;
  move?: { frameId: FrameId; projectId: ProjectId };
}

const refuse = (message: string, details: Record<string, unknown>): AppError =>
  new AppError('INVALID_INPUT', message, { details });

/** The workspace of project `id`, which must be open. @throws {AppError} `NOT_FOUND`. */
const workspaceOf = (deps: PlaceBoardDeps, id: ProjectId): WorkspaceId =>
  requireProject(deps.projects, id).workspaceId;

/** Checks that project `id` is in `workspaceId`. @throws {AppError} `NOT_FOUND`; `INVALID_INPUT` (`workspaces`) for another workspace's. */
const requireInWorkspace = (
  deps: PlaceBoardDeps,
  id: ProjectId,
  workspaceId: WorkspaceId,
): void => {
  if (workspaceOf(deps, id) !== workspaceId) {
    throw refuse(`Project ${id} is in another workspace`, { reason: 'workspaces', id });
  }
};

/** The card's main that stands for a frame of the call (a version stands for its card), which must be active. */
const mainOf = (deps: PlaceBoardDeps, id: FrameId): Frame => {
  const frame = markedFrame(deps.frames, needFrame(deps.frames, id));
  refuseInactive([frame], 'only active frames stand on the board');
  return frame;
};

const planFrame = (
  deps: PlaceBoardDeps,
  item: Extract<BoardPlaceItem, { kind: 'frame' }>,
): Planned => {
  const frame = mainOf(deps, item.id);
  const workspaceId = requireBoardWorkspace(deps.workspaces, workspaceOf(deps, frame.projectId)).id;
  const target = item.projectId ?? frame.projectId;
  requireInWorkspace(deps, target, workspaceId);
  const card = cardIdOf(frame);
  const was = deps.boards.cardPlaces().get(card);
  return {
    workspaceId,
    was: {
      kind: 'frame',
      id: item.id,
      was: was === undefined ? null : { x: was.x, y: was.y },
      projectId: frame.projectId,
    },
    write: { kind: 'card', cardId: card, point: { x: item.x, y: item.y } },
    ...(target === frame.projectId ? {} : { move: { frameId: frame.id, projectId: target } }),
  };
};

const planSection = (
  deps: PlaceBoardDeps,
  item: Extract<BoardPlaceItem, { kind: 'section' }>,
): Planned => {
  const workspaceId = requireBoardWorkspace(deps.workspaces, workspaceOf(deps, item.id)).id;
  const was = deps.boards.sectionPlaces().get(item.id);
  return {
    workspaceId,
    was: { kind: 'section', id: item.id, was: was ?? null },
    write: { kind: 'section', projectId: item.id, point: { x: item.x, y: item.y } },
  };
};

const planNote = (
  deps: PlaceBoardDeps,
  item: Extract<BoardPlaceItem, { kind: 'note' }>,
): Planned => {
  const found = deps.boards.findNote(item.id);
  if (found === undefined) {
    throw new AppError('NOT_FOUND', `No note ${item.id}`, { details: { id: item.id } });
  }
  if (typeof item.projectId === 'string') {
    requireInWorkspace(deps, item.projectId, found.workspaceId);
  }
  const { note } = found;
  return {
    workspaceId: found.workspaceId,
    was: {
      kind: 'note',
      id: item.id,
      was: { x: note.x, y: note.y },
      // `null` for a note on the board: put back as it is, it leaves the section the call put it in
      projectId: note.projectId ?? null,
    },
    write: {
      kind: 'note',
      id: item.id,
      point: { x: item.x, y: item.y },
      projectId: item.projectId,
    },
  };
};

const planItem = (deps: PlaceBoardDeps, item: BoardPlaceItem): Planned => {
  switch (item.kind) {
    case 'frame':
      return planFrame(deps, item);
    case 'section':
      return planSection(deps, item);
    case 'note':
      return planNote(deps, item);
  }
};

/** The frames to move, by the project they go to. */
const movesOf = (planned: readonly Planned[]): Map<ProjectId, FrameId[]> => {
  const byProject = new Map<ProjectId, FrameId[]>();
  for (const { move } of planned) {
    if (move !== undefined) {
      byProject.set(move.projectId, [...(byProject.get(move.projectId) ?? []), move.frameId]);
    }
  }
  return byProject;
};

const changed = (bus: EventBus, workspaceId: WorkspaceId): void => {
  bus.publish({ type: 'board.changed', workspaceId, data: { workspaceId } });
};

/**
 * Builds `board.place`: puts frames, sections and notes of one workspace where they were dropped. Every item is checked first,
 * then the frames that changed section move (`frames.move`, so its refusals stand and nothing is stored when one comes), then
 * the places are written in one transaction, the frames in the order given (the later is drawn on top). A version stands for
 * its card's main.
 * @throws {AppError} `NOT_FOUND` for an unknown frame, project or note; `INVALID_INPUT` (`workspaces`) for things of several
 * workspaces or a project of another one, and for a frame that is not active; `CONFLICT` (`anonymous`) for the anonymous session's.
 */
export const makePlaceBoard =
  (deps: PlaceBoardDeps): PlaceBoard =>
  async ({ items, author }) => {
    const planned = items.map((item) => planItem(deps, item));
    const [first] = planned;
    if (first === undefined || planned.some((one) => one.workspaceId !== first.workspaceId)) {
      throw refuse('The things stand in different workspaces', { reason: 'workspaces' });
    }
    for (const [projectId, ids] of movesOf(planned)) {
      await deps.moveFrames({ ids, projectId, ...(author === undefined ? {} : { author }) });
    }
    deps.boards.setPlaces(planned.map((one) => one.write));
    changed(deps.bus, first.workspaceId);
    return { workspaceId: first.workspaceId, items: planned.map((one) => one.was) };
  };

/** The main of every card of a project that still has files, whatever its status (a trashed card keeps its place until restored). */
const mainsOf = (frames: Pick<FrameRepository, 'list'>, projectId: ProjectId): Frame[] => {
  const all: Frame[] = [];
  let cursor: string | undefined;
  do {
    const page = frames.list({
      projectId,
      versions: 'main',
      limit: 2000,
      ...(cursor === undefined ? {} : { cursor }),
    });
    all.push(...page.items.filter((frame) => frame.status !== 'purged'));
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return all;
};

/** What to drop: the sections, and the cards with the project and the frame that stands for each. */
interface Drops {
  sections: ProjectId[];
  cards: Map<CardId, { id: FrameId; projectId: ProjectId }>;
}

/** The sections and cards the whole of project `id` holds. */
const wholeProject = (deps: PlaceBoardDeps, id: ProjectId, workspaceId: WorkspaceId): Drops => {
  requireInWorkspace(deps, id, workspaceId);
  return {
    sections: [id],
    cards: new Map(
      mainsOf(deps.frames, id).map((frame) => [cardIdOf(frame), { id: frame.id, projectId: id }]),
    ),
  };
};

const merged = (parts: readonly Drops[]): Drops => ({
  sections: parts.flatMap((part) => part.sections),
  cards: new Map(parts.flatMap((part) => [...part.cards])),
});

/** The named things, each a section or the card a frame belongs to. */
const namedThings = (
  deps: PlaceBoardDeps,
  items: NonNullable<BoardUnplaceInput['items']>,
  workspaceId: WorkspaceId,
): Drops =>
  merged(
    items.map((item): Drops => {
      if (item.kind === 'section') {
        requireInWorkspace(deps, item.id, workspaceId);
        return { sections: [item.id], cards: new Map() };
      }
      const frame = markedFrame(deps.frames, needFrame(deps.frames, item.id));
      requireInWorkspace(deps, frame.projectId, workspaceId);
      return {
        sections: [],
        cards: new Map([[cardIdOf(frame), { id: frame.id, projectId: frame.projectId }]]),
      };
    }),
  );

const dropsOf = (deps: PlaceBoardDeps, input: BoardUnplaceInput): Drops => {
  const { workspaceId, projectId, items } = input;
  if (items !== undefined) {
    return namedThings(deps, items, workspaceId);
  }
  if (projectId !== undefined) {
    return wholeProject(deps, projectId, workspaceId);
  }
  return merged(
    deps.projects
      .list()
      .filter((project) => project.workspaceId === workspaceId)
      .map((project) => wholeProject(deps, project.id, workspaceId)),
  );
};

/**
 * Builds `board.unplace`, «Розкласти заново»: drops the stored places of the whole board, of one section (its own and its frames',
 * never a note's) or of the named things, so they flow again, and answers the places it dropped (what `board.place` puts back).
 * Nothing dropped sends nothing.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace, project or frame; `INVALID_INPUT` (`workspaces`); `CONFLICT` (`anonymous`).
 */
export const makeUnplaceBoard =
  (deps: PlaceBoardDeps): UnplaceBoard =>
  (input) =>
    Promise.try(() => {
      const { workspaceId } = input;
      requireBoardWorkspace(deps.workspaces, workspaceId);
      const { sections, cards } = dropsOf(deps, input);
      const sectionPlaces = deps.boards.sectionPlaces();
      const cardPlaces = deps.boards.cardPlaces();
      const droppedSections = sections.flatMap((id) => {
        const at = sectionPlaces.get(id);
        return at === undefined ? [] : [{ projectId: id, x: at.x, y: at.y }];
      });
      const droppedFrames = [...cards]
        .flatMap(([card, held]) => {
          const at = cardPlaces.get(card);
          return at === undefined ? [] : [{ held, at }];
        })
        .toSorted((a, b) => a.at.seq - b.at.seq)
        .map(({ held, at }) => ({ ...held, x: at.x, y: at.y }));
      deps.boards.dropSections(sections);
      deps.boards.dropCards([...cards.keys()]);
      if (droppedSections.length + droppedFrames.length > 0) {
        changed(deps.bus, workspaceId);
      }
      return { workspaceId, sections: droppedSections, frames: droppedFrames };
    });
