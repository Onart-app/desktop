import { useProjects, useScopeWorkspace } from '../../entities/project/index.ts';
import { useWorkspaces } from '../../entities/workspace/index.ts';
import { projectName, workspaceName } from '../../shared/lib/index.ts';

import type { ProjectId } from '@onart/contracts';

/** The longest project or workspace name a toast spells out; a toast is a short fact (ui-look). */
const TOAST_NAME_MAX = 24;

/** A name cut for a toast: whole when it fits, else its start and «…». */
function clipName(name: string): string {
  return name.length <= TOAST_NAME_MAX ? name : `${name.slice(0, TOAST_NAME_MAX).trimEnd()}…`;
}

/** Where frames went, as a toast says it. */
export interface Whereabouts {
  /** The project's name, cut for a toast. */
  readonly name: string;
  /** «Проєкт», and «Простір» / «Проєкт» when the project is in a workspace the user is not looking at. */
  readonly words: string;
  /** The project is in another workspace than the one on screen: the user does not see the frames arrive, so the toast names the place. */
  readonly elsewhere: boolean;
}

/**
 * The words that say where an act put frames (a move, a restore into a chosen project): the project's name, and — when its
 * workspace is not the one on screen, so the user does not see them arrive — the workspace's too. Names are cut for a toast
 * (`clipName`). Call it in `setup`; the answer reads the cached lists when asked.
 */
export function useWhereabouts(): (projectId: ProjectId) => Whereabouts {
  const projects = useProjects();
  const workspaces = useWorkspaces();
  const onScreen = useScopeWorkspace();
  return (projectId) => {
    const project = projects.data.value?.find((one) => one.id === projectId);
    const name = clipName(project === undefined ? '' : projectName(project));
    const space = workspaces.data.value?.find((one) => one.id === project?.workspaceId);
    const elsewhere = space !== undefined && onScreen.value !== null && space.id !== onScreen.value;
    return {
      name,
      words: elsewhere ? `«${clipName(workspaceName(space))}» / «${name}»` : `«${name}»`,
      elsewhere,
    };
  };
}
