import { w } from '../../shared/i18n/index.ts';
import { projectName } from '../../shared/lib/index.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';
import type { FrameId, Project, ProjectId } from '@onart/contracts';

/** The first row of the project choice when the frames come from several projects: each goes back where it was deleted from. */
export const RESTORE_ORIGIN = 'origin';
/** The last row of the project choice, and the choice when the workspace has no project to offer: a new project is made for them. */
export const RESTORE_NEW = 'new-project';

/** The first row of a restore whose frames all came from one project in the trash: that project comes back whole (`projects.undelete`) and the frames go into it. */
export const RESTORE_REVIVE = 'revive';

/** The words of the first row of a restore of frames from several projects: each frame goes back to the project it was deleted from. */
const backHome = (): string => w().web.features.frameActions.backHome;

/** The choice before anything is picked: a source project was deleted, so no row is the default and «Відновити» waits. */
export const RESTORE_NO_CHOICE = '';

/** What the dialog does with the frames: brings them back from the trash, moves them, or keeps them out of the anonymous session. */
export type PlaceKind = 'restore' | 'move' | 'keep';

/** The verb of each kind: the question, the primary button. */
export const placeVerbs = (): Readonly<Record<PlaceKind, string>> => ({
  restore: w().common.restore,
  move: w().web.features.frameActions.verbMove,
  keep: w().web.features.frameActions.verbKeep,
});

/**
 * A trashed frame and the project it was deleted from; `projectId` is absent when the caller does not know it, `deleted` is the
 * frame's `projectDeleted` (the studio's word that the source is a tombstone): a source that is gone.
 */
export interface RestoreSource {
  readonly id: FrameId;
  readonly projectId: ProjectId | undefined;
  readonly deleted?: boolean | undefined;
  /** The name of the source project when it is in the trash and can come back whole (the frame's `projectTrashed`, `revivableName`); absent for a living or a buried one. */
  readonly revivable?: string | undefined;
}

/** What the dialog is about: the frames, their distinct living projects, whether some frame's project is gone, and the project they share. */
export interface PlaceRequest {
  readonly kind: PlaceKind;
  readonly ids: readonly FrameId[];
  /** A restore's distinct living source projects (of the workspace on screen). */
  readonly sources: readonly ProjectId[];
  /** A restore's source project is gone for some frame. */
  readonly gone: boolean;
  /** A move's project every frame is in already: it is not offered. */
  readonly shared: ProjectId | null;
  /** A restore whose frames all came from one project in the trash: that project, offered back whole (`RESTORE_REVIVE`); null otherwise. */
  readonly revive: { readonly id: ProjectId; readonly name: string } | null;
  /** A restore's source projects that are in the trash and can come back whole, each once: «На свої місця» brings them back with the frames. */
  readonly revives: readonly {
    readonly id: ProjectId;
    readonly name: string;
    /** The request's frames that came from this project. */
    readonly frames: readonly FrameId[];
  }[];
  /** A restore's source project is gone for good for some frame: no way home for it (the choice waits for a project). */
  readonly buried: boolean;
}

/** The question: «Відновити кадр?», «Перемістити 3 кадри?», «Зберегти кадр?». */
export function placeQuestion(kind: PlaceKind, count: number): string {
  return w().web.features.frameActions.placeQuestion(placeVerbs()[kind], count);
}

/** The project in the trash that every one of `sources` came from, or null when some frame's source is another, living or buried. */
function reviveOf(sources: readonly RestoreSource[]): PlaceRequest['revive'] {
  const [first] = sources;
  if (first?.revivable === undefined || first.projectId === undefined) {
    return null;
  }
  const { projectId, revivable } = first;
  return sources.every((one) => one.deleted === true && one.projectId === projectId)
    ? { id: projectId, name: revivable }
    : null;
}

/** The projects in the trash that some of `sources` came from and that can come back whole, each once, with the frames that came from it. */
function revivesOf(sources: readonly RestoreSource[]): PlaceRequest['revives'] {
  const found = new Map<ProjectId, { name: string; frames: FrameId[] }>();
  for (const source of sources) {
    if (
      source.deleted === true &&
      source.projectId !== undefined &&
      source.revivable !== undefined
    ) {
      const one = found.get(source.projectId) ?? { name: source.revivable, frames: [] };
      one.frames.push(source.id);
      found.set(source.projectId, one);
    }
  }
  return [...found].map(([id, { name, frames }]) => ({ id, name, frames }));
}

/**
 * What a restore starts with for `sources` on the workspace on screen, given the ids of the projects that live there: the
 * request, and the choice: «Відновити колекцію» when the frames all came from one project in the trash, none when a source project is
 * gone for good, «На свої місця» for frames of several projects (living, or in the trash and able to come back), else the one living
 * source, the first project, or «Нова колекція».
 */
export function restoreStart(
  sources: readonly RestoreSource[],
  known: readonly ProjectId[],
): { request: PlaceRequest; target: string } {
  const homes = [
    ...new Set(
      sources.flatMap((source) =>
        source.deleted !== true &&
        source.projectId !== undefined &&
        known.includes(source.projectId)
          ? [source.projectId]
          : [],
      ),
    ),
  ];
  const gone = sources.some((source) => source.deleted === true);
  const revives = revivesOf(sources);
  const request: PlaceRequest = {
    kind: 'restore',
    ids: sources.map((source) => source.id),
    sources: homes,
    gone,
    shared: null,
    revive: reviveOf(sources),
    revives,
    buried: sources.some((source) => source.deleted === true && source.revivable === undefined),
  };
  if (request.revive !== null) {
    return { request, target: RESTORE_REVIVE };
  }
  if (request.buried) {
    return { request, target: RESTORE_NO_CHOICE };
  }
  return {
    request,
    target:
      homes.length + revives.length > 1 ? RESTORE_ORIGIN : (homes[0] ?? known[0] ?? RESTORE_NEW),
  };
}

/**
 * The rows of the project choice: the projects `offered`, a divider and «Нова колекція»; a restore of frames from several living
 * projects (or ones in the trash that can come back), on the workspace on screen, starts with «На свої місця», and one of frames
 * from a project in the trash with «Відновити колекцію «X»».
 */
export function placeEntries(
  offered: readonly Project[],
  asked: PlaceRequest | null,
  elsewhere: boolean,
): MenuEntry[] {
  const rows: MenuEntry[] = offered.map((project) => ({
    value: project.id,
    label: projectName(project),
    icon: 'project',
  }));
  const made: MenuEntry[] = [
    ...(rows.length > 0 ? ['sep' as const] : []),
    { value: RESTORE_NEW, label: w().web.features.frameActions.newCollection, icon: 'project-add' },
  ];
  const origin =
    asked?.kind === 'restore' &&
    !asked.buried &&
    asked.sources.length + asked.revives.length > 1 &&
    !elsewhere;
  const revived = asked?.revive ?? null;
  const revive: MenuEntry[] =
    revived !== null && !elsewhere
      ? [
          {
            value: RESTORE_REVIVE,
            label: w().web.features.frameActions.restoreCollection(revived.name),
            icon: 'restore',
          },
        ]
      : [];
  return origin
    ? [{ value: RESTORE_ORIGIN, label: backHome(), icon: 'restore' }, ...rows, ...made]
    : [...revive, ...rows, ...made];
}

/**
 * The project a restore names to the studio: undefined when each frame goes to its own (the choice is «На свої місця», or
 * the one living project all of them came from), else the chosen project.
 */
export function restoreProject(asked: PlaceRequest, chosen: string): ProjectId | undefined {
  const home = asked.sources.length === 1 && !asked.gone ? asked.sources[0] : undefined;
  return chosen === RESTORE_ORIGIN || chosen === RESTORE_REVIVE || chosen === home
    ? undefined
    : (chosen as ProjectId);
}

/** The project every one of `sources` is in, or null when they differ or one is unknown: a move does not offer it (ui-controls: rows that cannot apply are hidden). */
export function sharedSource(sources: readonly (ProjectId | undefined)[]): ProjectId | null {
  const [first] = sources;
  return first !== undefined && sources.every((source) => source === first) ? first : null;
}

/** The request of a move of `ids`: «Перемістити», or in the anonymous session «Зберегти» (nothing enters it, so no project is the frames' own). */
export function moveRequest(
  ids: readonly FrameId[],
  keeping: boolean,
  projectOf: (id: FrameId) => ProjectId | undefined,
): PlaceRequest {
  return {
    kind: keeping ? 'keep' : 'move',
    ids,
    sources: [],
    gone: false,
    shared: keeping ? null : sharedSource(ids.map(projectOf)),
    revive: null,
    revives: [],
    buried: false,
  };
}
