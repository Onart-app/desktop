import { describe, expect, it } from 'vitest';

import { projectNameTaken } from './name-taken.ts';

import type { ProjectId, WorkspaceId } from '@onart/contracts';

const project = (id: string, name: string, workspaceId: string) => ({
  id: id as ProjectId,
  name,
  workspaceId: workspaceId as WorkspaceId,
});

describe('projectNameTaken', () => {
  const projects = [
    project('p1', 'Banner', 'main'),
    project('p2', 'Logo', 'main'),
    project('p3', 'Session', 'session'),
    project('p4', 'Poster', 'other'),
  ];
  const workspaces = [
    { id: 'main' as WorkspaceId, kind: 'normal' as const },
    { id: 'other' as WorkspaceId, kind: 'normal' as const },
    { id: 'session' as WorkspaceId, kind: 'anonymous' as const },
  ];

  it('counts the projects of the same workspace in any letter case, bar the project itself and the anonymous session’s', () => {
    const taken = projectNameTaken(projects, workspaces, 'main' as WorkspaceId, 'p1' as ProjectId);

    expect(taken('logo')).toBe(true);
    expect(taken('BANNER')).toBe(false);
    expect(taken('Session')).toBe(false);
    expect(taken('New')).toBe(false);
  });

  it('leaves the names of another workspace free', () => {
    const taken = projectNameTaken(projects, workspaces, 'main' as WorkspaceId, 'p1' as ProjectId);

    expect(taken('Poster')).toBe(false);
  });
});
