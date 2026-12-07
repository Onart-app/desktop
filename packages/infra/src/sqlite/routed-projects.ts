import { AppError } from '@onart/contracts';

import { mergeLists } from './routing.ts';

import type { Routing } from './routing.ts';
import type { ProjectId } from '@onart/contracts';
import type { ProjectActivity, ProjectRepository, WorkspaceRepository } from '@onart/core';

/**
 * The project repository over both databases. Every method is spelled out, none inherited from a store: a method a
 * port gains is a compile error here until it says where it goes. `list` and the tombstones merge both in the repository's
 * own order (oldest first); a project is the stores' that hold it, whether or not it is closed for its deletion.
 */
export const routeProjects = (routing: Routing): ProjectRepository => {
  const ofProject = (id: ProjectId) => routing.ofProject(id);
  const oldest = (a: { createdAt: string }, b: { createdAt: string }): boolean =>
    a.createdAt <= b.createdAt;
  return {
    list: () =>
      mergeLists(
        routing.every().map((stores) => stores.projects.list()),
        oldest,
      ),
    positions: () => new Map(routing.every().flatMap((stores) => [...stores.projects.positions()])),
    setPositions: (places) => {
      for (const stores of routing.every()) {
        const mine = places.filter((place) => ofProject(place.id) === stores);
        if (mine.length > 0) {
          stores.projects.setPositions(mine);
        }
      }
    },
    findById: (id) => ofProject(id).projects.findById(id),
    findBySlug: (slug) => routing.first((stores) => stores.projects.findBySlug(slug)),
    insert: (project) => {
      routing.ofWorkspace(project.workspaceId).projects.insert(project);
    },
    rename: (id, name) => {
      ofProject(id).projects.rename(id, name);
    },
    pin: (id, at) => {
      ofProject(id).projects.pin(id, at);
    },
    setWorkspace: (id, workspaceId) => {
      const stores = ofProject(id);
      if (routing.ofWorkspace(workspaceId) !== stores) {
        throw new AppError(
          'INTERNAL',
          `Project ${id} cannot move to workspace ${workspaceId}: they are in different databases`,
          { details: { id, workspaceId } },
        );
      }
      stores.projects.setWorkspace(id, workspaceId);
    },
    close: (id) => {
      const stores = ofProject(id);
      stores.projects.close(id);
      routing.hold(id, stores);
    },
    reopen: (id) => {
      ofProject(id).projects.reopen(id);
      routing.release(id);
    },
    remove: (id) => {
      ofProject(id).projects.remove(id);
      routing.release(id);
    },
    bury: (id, at) => {
      ofProject(id).projects.bury(id, at);
      routing.release(id);
    },
    softBury: (id, at) => {
      ofProject(id).projects.softBury(id, at);
      routing.release(id);
    },
    findSoftTombstone: (id) => routing.first((stores) => stores.projects.findSoftTombstone(id)),
    unbury: (id, slug) => {
      ofProject(id).projects.unbury(id, slug);
    },
    findTombstone: (id) => routing.first((stores) => stores.projects.findTombstone(id)),
    listTombstones: () =>
      mergeLists(
        routing.every().map((stores) => stores.projects.listTombstones()),
        (a, b) => oldest(a.project, b.project),
      ),
    // a workspace delete refuses the session's workspace at both ends, and a session keeps no tombstone
    moveTombstones: (from, to) => routing.studio.projects.moveTombstones(from, to),
  };
};

/**
 * The workspace repository over both databases. The session's database holds the anonymous workspace and, from the
 * migrations, «Основний»: only the anonymous row is read from it, and an anonymous workspace is written nowhere else (it is
 * refused while the session has no database, never put in `studio.db`). `list` merges by position, the highest first.
 */
export const routeWorkspaces = (routing: Routing): WorkspaceRepository => {
  const sessionRows = () =>
    routing
      .session()
      ?.workspaces.list()
      .filter((workspace) => workspace.kind === 'anonymous') ?? [];
  return {
    list: () =>
      mergeLists(
        [routing.studio.workspaces.list(), sessionRows()],
        (a, b) => a.position >= b.position,
      ),
    // the order is the user's own: normal workspaces only, which live in `studio.db`
    setPositions: (places) => {
      routing.studio.workspaces.setPositions(places);
    },
    findById: (id) => {
      const mine = routing.session()?.workspaces.findById(id);
      return mine?.kind === 'anonymous' ? mine : routing.studio.workspaces.findById(id);
    },
    insert: (workspace) => {
      if (workspace.kind !== 'anonymous') {
        routing.studio.workspaces.insert(workspace);
        return;
      }
      const stores = routing.session();
      if (stores === undefined) {
        throw new AppError('INTERNAL', 'The anonymous session has no database open');
      }
      stores.workspaces.insert(workspace);
    },
    rename: (id, name) => {
      routing.ofWorkspace(id).workspaces.rename(id, name);
    },
    setLook: (id, look) => {
      routing.ofWorkspace(id).workspaces.setLook(id, look);
    },
    setFolder: (id, folder) => {
      routing.ofWorkspace(id).workspaces.setFolder(id, folder);
    },
    setStorage: (id, storageRoot) => {
      routing.ofWorkspace(id).workspaces.setStorage(id, storageRoot);
    },
    remove: (id) => {
      routing.ofWorkspace(id).workspaces.remove(id);
    },
  };
};

/** The panel's activity over both databases: each project's numbers come from the stores that hold it. */
export const routeProjectActivity = (routing: Routing): ProjectActivity => ({
  read: () =>
    new Map<ProjectId, { activeAt?: string; frames: number }>(
      routing.every().flatMap((stores) => [...stores.projectActivity.read()]),
    ),
  activeFrames: (projectId) => routing.ofProject(projectId).projectActivity.activeFrames(projectId),
  trashedFrames: (projectId) =>
    routing.ofProject(projectId).projectActivity.trashedFrames(projectId),
});
