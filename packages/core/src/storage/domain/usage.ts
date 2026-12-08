import { STORAGE_KINDS } from '@onart/contracts';

import type {
  ProjectId,
  StorageDrive,
  StorageKind,
  StorageKindTotal,
  StorageOwner,
  StoragePlace,
  StoragePlaceState,
  WorkspaceId,
} from '@onart/contracts';

/**
 * What an engine's folder is, as the server judges it at the listing: `in-use` (the home in force, or llama.cpp's folder in use),
 * `updating` (a build being made, or any build while an install, update or sync runs), `free` (an old build the studio made, which
 * may go), `foreign` (a folder the studio did not make: nothing here deletes it).
 */
export type BuildState = 'in-use' | 'updating' | 'free' | 'foreign';

/** An engine's folder: the state it stands in (which engine's build it is, only the server knows). */
export interface EngineBuild {
  readonly state: BuildState;
}

/** One place the studio keeps or reads, as the server describes it at each count (from the settings, the layout and the stores). */
export interface PlaceSpec {
  /** An engine's folder, or a cache folder of the engine's install (its wheels): its state decides the row's tick and the removal. */
  readonly build?: EngineBuild | undefined;
  readonly kind: StorageKind;
  /** What it is called: a folder's name, a project's name. */
  readonly label: string;
  /** What it sits under: a models root, a workspace's name. */
  readonly group?: string | undefined;
  readonly path: string;
  /** Only read, never changed. */
  readonly readOnly: boolean;
  readonly owner: StorageOwner;
  /** A project's frames: counted in the index, not on disk. */
  readonly items?: number | undefined;
  readonly workspaceId?: WorkspaceId | undefined;
  readonly projectId?: ProjectId | undefined;
}

/** What a place's last walk left: its figure and when it was measured. */
export interface Figure {
  readonly spec: PlaceSpec;
  readonly bytes: number | null;
  readonly files: number | null;
  readonly state: StoragePlaceState;
  /** When the figure was measured (epoch ms); `undefined` before the first walk ended. */
  readonly measuredAt: number | undefined;
  /** A trash's trashed frames and the time the oldest entered it. */
  readonly items?: number | undefined;
  readonly oldestAt?: number | undefined;
}

/** The drive a Windows path lies on: `E:` for a letter, `\\server\share` for a network share, empty for a path that names none. */
const driveOf = (path: string): string => {
  const letter = /^([A-Za-z]):/.exec(path)?.[1];
  if (letter !== undefined) {
    return `${letter.toUpperCase()}:`;
  }
  return /^\\\\[^\\]+\\[^\\]+/.exec(path)?.[0].toLowerCase() ?? '';
};

/** A folder as Windows compares paths: one slash, no trailing one, lower case. */
export const folderKey = (path: string): string =>
  path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();

/** The identity of a place between counts: its kind and its folder. */
export const placeKey = (kind: StorageKind, path: string): string => `${kind}:${folderKey(path)}`;

/** A figure as the API shows it. */
export const toPlace = (figure: Figure): StoragePlace => {
  const { spec } = figure;
  return {
    key: placeKey(spec.kind, spec.path),
    kind: spec.kind,
    label: spec.label,
    ...(spec.group === undefined ? {} : { group: spec.group }),
    path: spec.path,
    drive: driveOf(spec.path),
    readOnly: spec.readOnly,
    owner: spec.owner,
    bytes: figure.bytes,
    files: figure.files,
    state: figure.state,
    measuredAt: figure.measuredAt === undefined ? null : new Date(figure.measuredAt).toISOString(),
    ...(figure.items === undefined ? {} : { items: figure.items }),
    ...(figure.oldestAt === undefined ? {} : { oldestAt: new Date(figure.oldestAt).toISOString() }),
    ...(spec.workspaceId === undefined ? {} : { workspaceId: spec.workspaceId }),
    ...(spec.projectId === undefined ? {} : { projectId: spec.projectId }),
  };
};

/** What each kind takes, every kind in the list's order: Onart's bytes (a place that is not read-only) and the read-only ones apart. */
export const kindTotals = (places: readonly StoragePlace[]): StorageKindTotal[] =>
  STORAGE_KINDS.map((kind) => {
    const own = places.filter((place) => place.kind === kind);
    const sum = (readOnly: boolean): number =>
      own
        .filter((place) => place.readOnly === readOnly)
        .reduce((total, place) => total + (place.bytes ?? 0), 0);
    return {
      kind,
      bytes: sum(false),
      readOnlyBytes: sum(true),
      counting: own.some((place) => place.state === 'counting'),
    };
  });

/** A drive the places live on, before its room is read: Onart's bytes on it and a path of it to ask about. */
export interface DriveGroup extends Pick<StorageDrive, 'drive' | 'onartBytes' | 'counting'> {
  readonly probePath: string;
}

/** The places grouped by their drive, in the order the drives are first met: what Onart holds on each. */
export const driveGroups = (places: readonly StoragePlace[]): DriveGroup[] => {
  const groups = new Map<string, DriveGroup>();
  for (const place of places) {
    const kept = groups.get(place.drive);
    groups.set(place.drive, {
      drive: place.drive,
      probePath: kept?.probePath ?? place.path,
      onartBytes: (kept?.onartBytes ?? 0) + (place.readOnly ? 0 : (place.bytes ?? 0)),
      counting: (kept?.counting ?? false) || place.state === 'counting',
    });
  }
  return [...groups.values()];
};
