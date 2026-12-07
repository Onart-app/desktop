import { AppError } from '@onart/contracts';

import { assertActiveFrame, isSessionProject, sheetGrid } from '../../frames/index.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { ContactSheets, FrameRepository } from '../../frames/index.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { TurnRepository } from './ports.ts';
import type { Frame, FrameId, TurnId, TurnSheetInput, TurnSheetResult } from '@onart/contracts';

/** The frames read from the repository per page. */
const PAGE = 200;

/** What `makeTurnSheet` needs. */
export interface TurnSheetDeps {
  turns: Pick<TurnRepository, 'findById'>;
  frames: Pick<FrameRepository, 'list' | 'findById'>;
  /** With `workspaces`, tells a turn of the anonymous session: a sheet is a plain picture that leaves the studio, the session lets none out. */
  projects: Pick<ProjectRepository, 'findById'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  sheets: ContactSheets;
}

/** Answers `turns.sheet`. */
export type TurnSheet = (input: TurnSheetInput) => Promise<TurnSheetResult>;

/** Refuses a sheet of the anonymous session: its pictures are sealed, and the session lets no plain picture out. */
const refuseSession = (
  deps: TurnSheetDeps,
  projectId: Frame['projectId'],
  details: Record<string, unknown>,
  what: string,
): void => {
  if (isSessionProject(deps.workspaces, deps.projects.findById(projectId))) {
    throw conflictRefusal(
      'anonymous',
      `${what} of the anonymous session has no contact sheet`,
      details,
    );
  }
};

/** A turn's active frames in request order (the repository lists the newest first). */
const framesOfTurn = (deps: TurnSheetDeps, id: TurnId): Frame[] => {
  const turn = deps.turns.findById(id);
  if (turn === undefined) {
    throw new AppError('NOT_FOUND', `No turn ${id}`, { details: { id } });
  }
  refuseSession(deps, turn.projectId, { id }, 'A turn');
  const found: Frame[] = [];
  let cursor: string | undefined;
  do {
    const page = deps.frames.list({ turnId: id, status: 'active', limit: PAGE, cursor });
    found.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  if (found.length === 0) {
    throw new AppError('NOT_FOUND', `Turn ${id} has no active frames yet`, { details: { id } });
  }
  return found.reverse();
};

/** The chosen frames in the order given (a frame named twice once). */
const framesOfList = (deps: TurnSheetDeps, ids: readonly FrameId[]): Frame[] =>
  [...new Set(ids)].map((id) => {
    const frame = deps.frames.findById(id);
    if (frame === undefined) {
      throw new AppError('NOT_FOUND', `No frame ${id}`, { details: { frameId: id } });
    }
    assertActiveFrame(frame);
    refuseSession(deps, frame.projectId, { frameId: id }, 'A frame');
    return frame;
  });

/**
 * Builds the `turns.sheet` use case: one PNG with the turn's active frames in request order, or with a
 * chosen list of frames in the order given, composed in memory and handed to the caller: the studio keeps no sheet.
 * A turn or frame of the anonymous session is refused: its pictures are sealed, and the session lets no plain
 * picture out. A sheet is never a frame.
 * @throws {AppError} `NOT_FOUND` for an unknown turn or frame, a turn with no active frame (queued, failed or all
 * trashed), or a frame file gone from disk; `INVALID_INPUT` for a trashed frame in a list; `INTERNAL` when a frame cannot be
 * decoded; `CONFLICT` (`details.reason: 'anonymous'`) for a session turn or frame.
 */
export const makeTurnSheet =
  (deps: TurnSheetDeps): TurnSheet =>
  async (input) => {
    const found = 'id' in input ? framesOfTurn(deps, input.id) : framesOfList(deps, input.frameIds);
    const first = found[0];
    if (first === undefined) {
      throw new AppError('INVALID_INPUT', 'A contact sheet needs at least one frame');
    }
    const { png, width, height } = await deps.sheets.compose({
      sources: found.map((frame) => frame.files.image.win),
      grid: sheetGrid(found.length, first.width / first.height),
    });
    return { png, width, height, frames: found.length };
  };
