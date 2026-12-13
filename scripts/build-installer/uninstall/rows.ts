/**
 * The five rows of the uninstall page, as `offer.ts` offers them: the program, the pictures and projects, the data folder, the
 * engines and the models. Each row is the folders it takes (a folder that holds the marker of a folder Onart made goes whole, any
 * other only by the files Onart's records name) and who else keeps it. Only `node:` and its own folder are imported.
 */
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';

import {
  absolute,
  holdsOther,
  isBelow,
  isIn,
  isLink,
  same,
  subfolders,
  touches,
  walk,
} from './files.ts';
import { COMFY_HOME, LLAMA_FOLDER, engineEntries, llamaEntries } from './engine.ts';
import {
  MADE_MARKER,
  STUDIO_DATABASE,
  hashRecords,
  isMarked,
  knownHash,
  modelKey,
} from './records.ts';

import type { Weight } from './files.ts';
import type { FrameRecord, Origins, OtherCopy, Places } from './records.ts';

/** What a row is, and the key `apply` is given for it: the rows of the page, in the order it shows them. */
export type OfferKey = 'program' | 'gallery' | 'data' | 'engines' | 'models';

/** A folder a row takes, and whether it holds the marker of a folder Onart made. */
export interface Place {
  readonly folder: string;
  readonly marked: boolean;
}

/** One row of the page. */
export interface OfferItem {
  readonly key: OfferKey;
  /** The folder the row lives in, as shown. */
  readonly where: string;
  readonly bytes: number;
  readonly count: number;
  /** The count ran out of its time: `bytes` and `count` are a lower bound. */
  readonly partial: boolean;
  /** The folder of another copy of Onart that still uses this: the row has no tick and `apply` never takes it. */
  readonly keptBy: string | undefined;
  /** The row's folder holds no marker: a tick takes only what Onart's records name. */
  readonly unmarked: boolean;
  /** The engines a row of the engines holds, in words that are the same in every language (`ComfyUI, llama.cpp`). */
  readonly names: string;
  /** The folders a tick takes; one more than the row's own for a gallery with projects elsewhere. */
  readonly places: readonly Place[];
  /** What a tick takes out of the places without a marker: the files Onart's records name, each below its place. */
  readonly paths: readonly string[];
}

/** A row before it is weighed. */
export type Draft = Omit<OfferItem, 'bytes' | 'count' | 'partial'>;

/** Weighs the paths of one row, without the places `skip` names. */
export type Weigher = (paths: readonly string[], skip: readonly string[]) => Weight;

/** The facts every row is judged by. */
export interface Seen {
  readonly places: Places;
  readonly origins: Origins;
  readonly engineSharers: readonly OtherCopy[];
  readonly modelUsers: readonly OtherCopy[];
  /** Weighs folders and files, leaving out the places of other rows; a removal weighs nothing. */
  readonly weighing: Weigher;
  /** Whether a checkout file is proved unchanged by its bytes (the removal) or only by its size (the page's count). */
  readonly verify: boolean;
}

/** What `offerOf` found: the places, the rows, and whether another copy of Onart lists itself in the roots' records. */
export interface Offer {
  readonly places: Places;
  readonly items: OfferItem[];
  readonly sharedEngines: boolean;
  readonly sharedModels: boolean;
}

/** Whether `folder` is a real folder: not a link or junction, which a row never takes or follows. */
export const isFolder = (folder: string): boolean => existsSync(folder) && !isLink(folder);

/** The place `folder` is, with its marker read. */
const placeOf = (folder: string): Place => ({ folder, marked: isMarked(folder) });

/** `folders` once each, in order. */
const distinct = (folders: readonly string[]): string[] =>
  folders.filter((folder, at) => folders.findIndex((other) => same(other, folder)) === at);

/** The row without its weight. */
const draftOf = (
  key: OfferKey,
  places: readonly Place[],
  rest: Partial<Pick<Draft, 'where' | 'keptBy' | 'names' | 'paths'>> = {},
): Draft => {
  const where = rest.where ?? places[0]?.folder ?? '';
  return {
    key,
    where,
    keptBy: rest.keptBy,
    unmarked: places.find((place) => same(place.folder, where))?.marked === false,
    names: rest.names ?? '',
    places,
    paths: rest.paths ?? [],
  };
};

/** The program: the install folder, which the uninstaller removes by name itself; `apply` never takes it. */
const programRow = ({ places }: Seen): Draft[] =>
  existsSync(places.install)
    ? [draftOf('program', [{ folder: places.install, marked: true }])]
    : [];

/**
 * The files the database's frames name in `folder`: each frame's picture and sidecar, by the paths its record holds, never by a
 * name's likeness (a file of his that shares a frame's name, a `.psd` saved beside it, is no frame's).
 */
const frameFiles = (frames: readonly FrameRecord[], folder: string): string[] =>
  distinct(
    frames.flatMap(({ files }) =>
      files.filter((file) => isBelow(folder, file) && existsSync(file) && !isLink(file)),
    ),
  );

/**
 * What the unmarked gallery `folder` gives up: the project folders the database names inside it that hold the marker (Onart made
 * them: each goes whole, as a marked place does, one inside another named by the outer one), then the frames' files. Only the
 * database's project folders are looked at, never a walk for markers: a marked folder of another copy stays its own.
 */
const unmarkedGallery = (seen: Seen, folder: string): string[] => {
  const made = seen.origins.projectRoots
    .flatMap((root) => absolute(root) ?? [])
    .filter((root) => isBelow(folder, root) && isFolder(root) && isMarked(root));
  const outer = made.filter((one) => !made.some((other) => isBelow(other, one)));
  return distinct([...outer, ...frameFiles(seen.origins.frames, folder)]);
};

/** The gallery's folder and the project folders that lie elsewhere: whole when marked, else the frames the database lists. */
const galleryRow = (seen: Seen): Draft[] => {
  const { places, origins } = seen;
  const outside = origins.projectRoots
    .map((root) => absolute(root))
    .filter((root): root is string => root !== undefined && !isIn(root, [places.gallery]));
  const holding = distinct([places.gallery, ...outside])
    .filter(isFolder)
    .map(placeOf)
    .map((place) => ({
      place,
      paths: place.marked ? [] : unmarkedGallery(seen, place.folder),
    }))
    .filter(({ place, paths }) =>
      place.marked ? holdsOther(place.folder, [MADE_MARKER]) : paths.length > 0,
    );
  const first = holding.find(({ place }) => same(place.folder, places.gallery)) ?? holding[0];
  if (first === undefined) return [];
  return [
    draftOf(
      'gallery',
      holding.map(({ place }) => place),
      { where: first.place.folder, paths: holding.flatMap(({ paths }) => paths) },
    ),
  ];
};

/** The data folder: whole, and only when it holds the studio's database; the pointer to it in the install folder goes with it. */
const dataRow = ({ places }: Seen): Draft[] =>
  isFolder(places.dataDir) && existsSync(join(places.dataDir, STUDIO_DATABASE))
    ? [draftOf('data', [{ folder: places.dataDir, marked: true }])]
    : [];

/** The engines the folder holds, by the records of each build: the ones in force and the other builds of the root. */
const engineFindings = (seen: Seen): { names: string; entries: string[] } => {
  const { places } = seen;
  const resources = join(places.install, 'resources', 'engine');
  const builds = subfolders(places.enginesDir)
    .filter((name) => COMFY_HOME.test(name))
    .map((name) => join(places.enginesDir, name));
  const homes = distinct([places.engineHome, ...builds]).map((home) =>
    engineEntries(home, resources, seen.verify),
  );
  const llama = subfolders(places.enginesDir)
    .filter((name) => LLAMA_FOLDER.test(name))
    .flatMap((name) => llamaEntries(join(places.enginesDir, name)) ?? []);
  return {
    names: [
      homes.some((home) => home !== undefined) ? 'ComfyUI' : '',
      llama.length > 0 ? 'llama.cpp' : '',
    ]
      .filter(Boolean)
      .join(', '),
    entries: [...homes.flatMap((home) => home ?? []), ...llama],
  };
};

/** The engines' folder: whole when marked, else every build by its records. Another copy that lists itself in it keeps it all. */
const enginesRow = (seen: Seen): Draft[] => {
  const root = seen.places.enginesDir;
  if (!isFolder(root)) return [];
  const place = placeOf(root);
  const { names, entries } = engineFindings(seen);
  const holds = place.marked ? holdsOther(root, [MADE_MARKER]) : entries.length > 0;
  if (!holds) return [];
  return [
    draftOf('engines', [place], {
      names,
      keptBy: seen.engineSharers[0]?.folder,
      paths: place.marked ? [] : entries,
    }),
  ];
};

/**
 * Whether Onart's records say it downloaded `file`: a language-model, LoRA or helper origin names its sha256, or an image-model
 * record names its sha256 and its path under the models folder. A hash match proves the bytes and never who put them there, so
 * a file of his that equals a catalog file is no one's but his.
 */
const isOurs = (origins: Origins, models: string, file: string, sha: string): boolean =>
  origins.lora.has(sha) ||
  origins.llm.has(sha) ||
  origins.helper.has(sha) ||
  origins.model.has(modelKey(sha, relative(models, file).replaceAll('\\', '/')));

/** The downloads Onart's records vouch for: a file whose unchanged bytes the hash caches know and an origin record names. */
const downloaded = ({ places, origins }: Seen): string[] => {
  if (!origins.known) return [];
  const records = hashRecords(places.dataDir);
  return walk(places.modelsRoot).files.filter((file) => {
    const sha = knownHash(records, file);
    return sha !== undefined && isOurs(origins, places.modelsRoot, file, sha);
  });
};

/**
 * The models' folder: whole when marked, else the downloads of Onart's records. A copy that uses the folder (the one its config
 * names, else the models folder beside its data folder, the installed and the repo's layout alike) keeps it.
 */
const modelsRow = (seen: Seen): Draft[] => {
  const { places, modelUsers } = seen;
  if (!isFolder(places.modelsRoot)) return [];
  const place = placeOf(places.modelsRoot);
  const paths = place.marked ? [] : downloaded(seen);
  const holds = place.marked ? holdsOther(place.folder, [MADE_MARKER]) : paths.length > 0;
  if (!holds) return [];
  const keptBy = modelUsers.find((other) =>
    touches(absolute(other.paths.models) ?? join(other.folder, 'models'), places.modelsRoot),
  )?.folder;
  return [draftOf('models', [place], { keptBy, paths })];
};

/** The rows of a page, in the order it shows them, each made from what {@link Seen} holds. */
export const draftsOf = (seen: Seen): Draft[] =>
  [programRow, galleryRow, dataRow, enginesRow, modelsRow].flatMap((row) => row(seen));
