import {
  AppError,
  ID_PREFIXES,
  isRecord,
  pathPairFromWindows,
  TERMINAL_JOB_STATES,
} from '@onart/contracts';

import { joinPath, makeGalleryRebase } from '../../projects/index.ts';

import type { IdGen, IdKind } from '../../system/index.ts';

/** One cell of a database row as SQLite gives it. */
export type Cell = string | number | null;
/** One row of a table, by column. */
export type Row = Readonly<Record<string, Cell>>;

/**
 * The tables a gallery file carries, in the order an import inserts them (each after the tables it points at). Presets here are a
 * project's own (`project_id` set); the global ones go in the settings file.
 */
export const GALLERY_TABLES = [
  'workspaces',
  'projects',
  'threads',
  'turns',
  'frames',
  'jobs',
  'assets',
  'collections',
  'collection_frames',
  'board_sections',
  'board_cards',
  'board_notes',
  'pick_journal',
  'presets',
] as const;
/** A table a gallery file carries. */
export type GalleryTable = (typeof GALLERY_TABLES)[number];
/** A gallery file's rows, by table. */
export type GalleryRows = Readonly<Record<GalleryTable, readonly Row[]>>;

/** Whether a cell names one of `ids`. */
const among = (ids: ReadonlySet<Cell>) => (cell: Cell | undefined) => ids.has(cell ?? null);

/**
 * The rows of the chosen workspaces (all when `workspaces` is absent) whose frames `keepFrame` keeps, with everything that hangs
 * from them and nothing that points outside: a collection's, the journal's and the board's rows of a frame left out go with it,
 * and a job whose frame is left out keeps its record without the link.
 */
export const narrowGallery = (
  rows: GalleryRows,
  workspaces: readonly string[] | undefined,
  keepFrame: (frame: Row) => boolean = () => true,
): GalleryRows => {
  const spaces = rows.workspaces.filter((row) => workspaces?.includes(String(row.id)) ?? true);
  const inSpace = among(new Set(spaces.map((row) => row.id ?? null)));
  const projects = rows.projects.filter((row) => inSpace(row.workspace_id));
  const inProject = among(new Set(projects.map((row) => row.id ?? null)));
  const frames = rows.frames.filter((row) => inProject(row.project_id) && keepFrame(row));
  const frameIds = new Set(frames.map((row) => row.id ?? null));
  const cards = among(new Set(frames.map((row) => row.card_id ?? null)));
  const collections = rows.collections.filter((row) => inSpace(row.workspace_id));
  const inCollection = among(new Set(collections.map((row) => row.id ?? null)));
  const ofFrame = among(frameIds);
  return {
    workspaces: spaces,
    projects,
    threads: rows.threads.filter((row) => inProject(row.project_id)),
    turns: rows.turns.filter((row) => inProject(row.project_id)),
    jobs: rows.jobs
      .filter((row) => inProject(row.project_id))
      .map((row) =>
        row.frame_id === null || ofFrame(row.frame_id) ? row : { ...row, frame_id: null },
      ),
    frames,
    assets: rows.assets.filter((row) => inProject(row.project_id)),
    collections,
    collection_frames: rows.collection_frames.filter(
      (row) => inCollection(row.collection_id) && ofFrame(row.frame_id),
    ),
    board_sections: rows.board_sections.filter((row) => inProject(row.project_id)),
    board_cards: rows.board_cards.filter((row) => cards(row.card_id)),
    board_notes: rows.board_notes.filter(
      (row) => inSpace(row.workspace_id) && (row.project_id === null || inProject(row.project_id)),
    ),
    pick_journal: rows.pick_journal.filter((row) => ofFrame(row.frame_id)),
    presets: rows.presets.filter((row) => inProject(row.project_id)),
  };
};

/** The tables whose `id` column is a studio id: each gets a new one on import. */
const ID_TABLES: readonly GalleryTable[] = [
  'workspaces',
  'projects',
  'threads',
  'turns',
  'jobs',
  'frames',
  'assets',
  'collections',
  'board_notes',
  'presets',
];

/** The id kind of each prefix. */
const KIND_OF_PREFIX = new Map<string, IdKind>(
  Object.entries(ID_PREFIXES).map(([kind, prefix]) => [prefix, kind as IdKind]),
);

/** What the studio an import lands in holds: the names and slugs taken, its gallery folder, the room its folders leave. */
export interface GalleryImportHere {
  readonly workspaceNames: readonly string[];
  readonly slugs: readonly string[];
  /** This PC's gallery folder: every imported project gets a new folder in it. */
  readonly gallery: string;
  /** Whether a folder exists (or is otherwise taken) at `root`. */
  readonly rootTaken: (root: string) => boolean;
  /** The position the first imported workspace takes; the others follow it. */
  readonly firstPosition: number;
  readonly ids: IdGen;
}

/** What an import writes: the rows as they go into this studio, the rewrite of a sidecar's document, and each file's new place. */
export interface GalleryImportPlan {
  readonly rows: GalleryRows;
  /** A document of the file (a sidecar) with every id and path made this studio's. */
  readonly rewrite: (value: unknown) => unknown;
  /** The new place of a file the file carried, by its old Windows path; `undefined` for a path in no carried project's folder. */
  readonly placeOf: (path: string) => string | undefined;
}

const formatError = (what: string): AppError =>
  new AppError('INVALID_INPUT', `The gallery file is not one this studio reads: ${what}`, {
    details: { reason: 'format' },
  });

/** The first of `base`, `base<sep>2`, `base<sep>3`… that `taken` refuses not. */
export const freeName = (
  base: string,
  separator: string,
  taken: (name: string) => boolean,
): string => {
  let name = base;
  for (let number = 2; taken(name); number += 1) {
    name = `${base}${separator}${String(number)}`;
  }
  return name;
};

/** A new id for every id of the file: the rows' own and the frames' cards. */
const newIds = (rows: GalleryRows, ids: IdGen): Map<string, string> => {
  const map = new Map<string, string>();
  const add = (old: Cell): void => {
    if (typeof old !== 'string' || map.has(old)) {
      return;
    }
    const kind = KIND_OF_PREFIX.get(old.split('_')[0] ?? '');
    if (kind === undefined) {
      throw formatError(`an id of an unknown kind (${old})`);
    }
    map.set(old, ids.next(kind));
  };
  for (const table of ID_TABLES) {
    rows[table].forEach((row) => {
      add(row.id ?? null);
    });
  }
  rows.frames.forEach((row) => {
    add(row.card_id ?? null);
  });
  return map;
};

/** Every value of `node` with its ids and paths made this studio's; a `{ win, wsl }` pair moves as one. */
const rewriterOf = (
  ids: ReadonlyMap<string, string>,
  rebase: (path: string) => string | undefined,
) => {
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      return ids.get(node) ?? rebase(node) ?? node;
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (!isRecord(node)) {
      return node;
    }
    const moved =
      typeof node.win === 'string' && typeof node.wsl === 'string' ? rebase(node.win) : undefined;
    const pair = moved === undefined ? {} : pathPairFromWindows(moved);
    return {
      ...Object.fromEntries(Object.entries(node).map(([key, one]) => [key, walk(one)])),
      ...pair,
    };
  };
  return walk;
};

/** A cell rewritten: a JSON text cell inside, a plain one as a whole. */
const cellOf = (cell: Cell, walk: (node: unknown) => unknown): Cell => {
  if (typeof cell !== 'string') {
    return cell;
  }
  if (cell.startsWith('{') || cell.startsWith('[')) {
    try {
      return JSON.stringify(walk(JSON.parse(cell)));
    } catch {
      // not JSON after all: a plain text that happens to start with a bracket, rewritten as a whole below
    }
  }
  return walk(cell) as string;
};

/** Each imported project's new folder and slug: a slug and a folder free here, in this PC's gallery. */
const placesOf = (
  rows: GalleryRows,
  here: GalleryImportHere,
): Map<string, { slug: string; root: string }> => {
  const slugs = new Set(here.slugs);
  const places = new Map<string, { slug: string; root: string }>();
  for (const project of rows.projects) {
    const slug = freeName(
      String(project.slug),
      '-',
      (one) => slugs.has(one) || here.rootTaken(joinPath(here.gallery, one)),
    );
    slugs.add(slug);
    places.set(String(project.id), { slug, root: joinPath(here.gallery, slug) });
  }
  return places;
};

/** The rebase of every carried project's folder to its new one (the longest folder that holds a path wins). */
const rebaseOf = (rows: GalleryRows, places: ReadonlyMap<string, { root: string }>) => {
  const moves = rows.projects
    .map((project) => ({
      from: String(project.output_root),
      to: places.get(String(project.id))?.root ?? '',
    }))
    .sort((a, b) => b.from.length - a.from.length)
    .map(({ from, to }) => makeGalleryRebase(from, to));
  return (path: string): string | undefined => {
    for (const move of moves) {
      const moved = move(path);
      if (moved !== undefined) {
        return moved;
      }
    }
    return undefined;
  };
};

/** The columns a table's rows take in this studio beyond the rewrite: names, places, a state that cannot run here. */
const fixesOf = (
  rows: GalleryRows,
  here: GalleryImportHere,
  places: ReadonlyMap<string, { slug: string; root: string }>,
): ((table: GalleryTable, row: Row, index: number) => Record<string, Cell>) => {
  const names = new Set(here.workspaceNames);
  const workspaceNames = rows.workspaces.map((row) => {
    const name = freeName(String(row.name), ' ', (one) => names.has(one));
    names.add(name);
    return name;
  });
  return (table, row, index) => {
    switch (table) {
      case 'workspaces':
        return {
          name: workspaceNames[index] ?? String(row.name),
          kind: 'normal',
          folder: null,
          storage_root: null,
          position: here.firstPosition + index,
        };
      case 'projects': {
        const place = places.get(String(row.id));
        return {
          slug: place?.slug ?? null,
          output_root: place?.root ?? null,
          deleted_at: null,
          soft_slug: null,
        };
      }
      case 'jobs':
        return TERMINAL_JOB_STATES.some((state) => state === row.state)
          ? {}
          : { state: 'cancelled' };
      case 'assets':
        return { moving: null };
      case 'presets':
        return { builtin: 0 };
      default:
        return {};
    }
  };
};

/**
 * How a gallery file's rows enter this studio, adding only: every row takes a new id (so nothing of the studio is ever named),
 * each workspace is a new one (a name taken gets a number: «Harbour 2») with this PC's default place, each project a new folder in
 * this PC's gallery under a free slug, every path in a row or a sidecar follows its project to that folder, and a job that had not
 * ended on the other PC reads as cancelled. The pick journal's own numbers are left to this studio.
 * @throws {AppError} `INVALID_INPUT` (`reason: 'format'`) for an id of a kind the studio does not know
 */
export const planGalleryImport = (
  rows: GalleryRows,
  here: GalleryImportHere,
): GalleryImportPlan => {
  const ids = newIds(rows, here.ids);
  const places = placesOf(rows, here);
  const rebase = rebaseOf(rows, places);
  const walk = rewriterOf(ids, rebase);
  const fixes = fixesOf(rows, here, places);
  const out = Object.fromEntries(
    GALLERY_TABLES.map((table) => [
      table,
      rows[table].map((row, index) => {
        // the pick journal's own numbers are this studio's to give
        const own =
          table === 'pick_journal'
            ? Object.entries(row).filter(([column]) => column !== 'seq')
            : Object.entries(row);
        const moved = Object.fromEntries(own.map(([column, cell]) => [column, cellOf(cell, walk)]));
        return { ...moved, ...fixes(table, row, index) };
      }),
    ]),
  ) as unknown as GalleryRows;
  return { rows: out, rewrite: walk, placeOf: rebase };
};
