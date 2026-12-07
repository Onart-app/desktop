import { DraftPatchSchema, modeInputs, parseStored } from '@onart/contracts';

import { requireWorkspace } from '../../projects/index.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { WorkspaceRepository, StudioMeta } from '../../projects/index.ts';
import type { AdapterRegistry } from './ports.ts';
import type {
  DraftGetInput,
  DraftPatch,
  DraftSetInput,
  Workspace,
  WorkspaceId,
} from '@onart/contracts';

/** What the draft use cases need. */
export interface DraftDeps {
  /** Where the drafts are kept: one text per workspace, in `studio.db`. */
  meta: StudioMeta;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  /** The models whose largest `refs.max` caps the references of a draft. */
  adapters: Pick<AdapterRegistry, 'list'>;
}

/** Answers `draft.get`. */
export type GetDraft = (input: DraftGetInput) => Promise<DraftPatch | null>;
/** Answers `draft.set`. */
export type SetDraft = (input: DraftSetInput) => Promise<DraftPatch>;
/** Forgets the draft of a workspace that is gone. */
export type ForgetDraft = (workspaceId: WorkspaceId) => void;

/** The `studio_meta` key of a workspace's draft. */
const draftKey = (workspaceId: WorkspaceId): string => `draft.${workspaceId}`;

/** The most references any mode of any model takes: no draft keeps more. */
const largestRefsMax = (adapters: Pick<AdapterRegistry, 'list'>): number =>
  Math.max(
    0,
    ...adapters
      .list()
      .flatMap(({ manifest }) =>
        Object.values(manifest.modes).map((mode) => modeInputs(mode).refs.max),
      ),
  );

/**
 * The workspace `workspaceId`, for a draft to be read or written.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace; `CONFLICT` (`anonymous`) for the session's: it keeps no draft.
 */
const need = (workspaces: DraftDeps['workspaces'], workspaceId: WorkspaceId): Workspace => {
  const workspace = requireWorkspace(workspaces, workspaceId);
  if (workspace.kind === 'anonymous') {
    throw conflictRefusal('anonymous', 'The anonymous session keeps no draft');
  }
  return workspace;
};

/** The draft stored for the workspace; `null` when none was written, or when the text is no draft this version reads. */
const stored = (meta: StudioMeta, workspaceId: WorkspaceId): DraftPatch | null => {
  const text = meta.read(draftKey(workspaceId));
  if (text === undefined || text === '') {
    return null;
  }
  try {
    const parsed = parseStored(DraftPatchSchema, JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    // a damaged text is the same as none: the panel starts blank, and the next write replaces it
    return null;
  }
};

/**
 * Builds `draft.get`: what the workspace's panel held when it was last written.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` (`anonymous`).
 */
export const makeGetDraft =
  ({ meta, workspaces }: DraftDeps): GetDraft =>
  ({ workspaceId }) =>
    Promise.try(() => {
      need(workspaces, workspaceId);
      return stored(meta, workspaceId);
    });

/**
 * Builds `draft.set`: puts the given fields into the workspace's draft, each replacing the stored one, and answers the draft as
 * stored. The references are cut at the largest `refs.max` of any model, so a draft never grows past what a request may carry.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` (`anonymous`: nothing is written for the session).
 */
export const makeSetDraft =
  ({ meta, workspaces, adapters }: DraftDeps): SetDraft =>
  ({ workspaceId, draft }) =>
    Promise.try(() => {
      need(workspaces, workspaceId);
      const merged: DraftPatch = { ...stored(meta, workspaceId), ...draft };
      const kept: DraftPatch =
        merged.refs === undefined
          ? merged
          : { ...merged, refs: merged.refs.slice(0, largestRefsMax(adapters)) };
      meta.write(draftKey(workspaceId), JSON.stringify(kept));
      return kept;
    });

/**
 * Builds the end of a workspace's draft: when the workspace no longer exists, the row stored for it is removed, so a deleted
 * workspace leaves no prompt and no row behind. A workspace that never had a draft (the anonymous session's included) gets none.
 */
export const makeForgetDraft =
  ({ meta, workspaces }: Pick<DraftDeps, 'meta' | 'workspaces'>): ForgetDraft =>
  (workspaceId) => {
    if (workspaces.findById(workspaceId) === undefined) {
      meta.remove(draftKey(workspaceId));
    }
  };
