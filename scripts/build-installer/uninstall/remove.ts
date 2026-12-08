/**
 * What `offer.ts apply` does to the ticked rows after they are chosen: the removal of one place, the records of the shared roots,
 * the folders a default uninstall leaves empty, and the list of what stayed for the finish page. Only `node:` and its own folder are
 * imported.
 */
import { existsSync, rmSync, rmdirSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';

import {
  absolute,
  crossesLink,
  holdsAny,
  holdsOther,
  isBelow,
  isIn,
  pruneUp,
  removeEntry,
  same,
  subfolders,
  walk,
} from './files.ts';
import { COMFY_HOME, LLAMA_FOLDER, holdsBuild } from './engine.ts';
import {
  ENGINES_ROOT_RECORD,
  MADE_MARKER,
  MODELS_ROOT_RECORD,
  POINTER_FILE,
  STUDIO_DATABASE,
  isMarked,
} from './records.ts';
import { isFolder } from './rows.ts';

import type { Offer, OfferItem, OfferKey, Place } from './rows.ts';

/** What the finish page says stayed: a row that was not ticked, a folder with files Onart did not make, or one that would not go whole. */
export interface Stayed {
  readonly kind: 'kept' | 'others' | 'failed';
  /** The row, or `others` for a folder that is no row's. */
  readonly row: OfferKey | 'others';
  readonly folder: string;
}

/** What `applyOffer` did: the rows removed, the bytes of the files that went, and what stayed. */
export interface Applied {
  readonly removed: string[];
  /** The summed size of the files the removal took away: what really went, not what the page counted. */
  readonly freed: number;
  readonly stayed: Stayed[];
}

/**
 * Takes the record file `name` out of `folder` (and the folder itself when that leaves it empty), the file Onart wrote there to say
 * the folder is shared. Only called once nothing of ours is left in the folder; a folder that holds anything else stays.
 */
const dropMarker = (folder: string, name: string): void => {
  rmSync(join(folder, name), { force: true });
  try {
    rmdirSync(folder); // only an empty folder goes
  } catch {
    // not empty or gone: what is in it stays, and the marker alone was ours
  }
};

/** Whether a build or a llama.cpp folder of ours still lies in the engines' root, or its engine home still holds a record. */
const enginesLeft = ({ places }: Offer): boolean =>
  holdsBuild(places.engineHome) ||
  subfolders(places.enginesDir)
    .filter((name) => COMFY_HOME.test(name) || LLAMA_FOLDER.test(name))
    .some((name) => holdsBuild(join(places.enginesDir, name)));

/**
 * The records of the shared roots of a folder without a marker, after a removal: the engines' record goes once no build stays and
 * no other copy lists itself in the folder, the models folder's once nothing but the record is left and no other copy uses it.
 */
export const dropRecords = (offer: Offer, removed: readonly string[]): void => {
  const { places } = offer;
  const unmarked = (key: OfferKey): boolean =>
    offer.items.find((item) => item.key === key)?.unmarked === true;
  if (
    removed.includes('engines') &&
    unmarked('engines') &&
    !offer.sharedEngines &&
    !enginesLeft(offer)
  ) {
    dropMarker(places.enginesDir, ENGINES_ROOT_RECORD);
  }
  if (!removed.includes('models') || !unmarked('models') || offer.sharedModels) return;
  const left = walk(places.modelsRoot).files;
  if (left.length === 1 && same(left[0] ?? '', join(places.modelsRoot, MODELS_ROOT_RECORD))) {
    dropMarker(places.modelsRoot, MODELS_ROOT_RECORD);
  }
};

/** How deep `folder` lies: the rows inside another row's folder go first. */
export const depthOf = (folder: string): number => folder.split(sep).length;

/** The paths no record-named removal ever takes: the gallery and its projects (unless the row is the gallery), the database, the config. */
const guardedFor = (offer: Offer, key: OfferKey): string[] => [
  ...(key === 'gallery' ? [] : [offer.places.gallery, ...offer.places.projectRoots]),
  join(offer.places.dataDir, STUDIO_DATABASE),
  offer.places.config,
];

/** What a removal is held by: the places of rows that stay, the folders it fails in. */
export interface Scope {
  /** The places of the rows that stay and the install folder: nothing in them goes. */
  readonly staying: readonly OfferItem[];
  /** The folders no row offers that stay whole all the same (a gallery of his files with no frame of ours left). */
  readonly held: readonly string[];
  /** The folders where something would not go. */
  readonly failed: Set<string>;
  /** Gains the size of every file the removal takes away. */
  readonly freed: { bytes: number };
}

/**
 * The places the config and the database name whose row is not ticked (unticked, kept by another copy, or no row because nothing of
 * ours is left in an unmarked folder): each that holds anything but the marker stays whole, wherever it lies in a ticked row's
 * folder. The gallery and the project folders count only their files; the data, engines and models folders any entry.
 */
export const heldFolders = (offer: Offer, ticked: readonly OfferItem[]): string[] => {
  const isTicked = (key: OfferKey): boolean => ticked.some((item) => item.key === key);
  const { gallery, projectRoots, dataDir, enginesDir, modelsRoot } = offer.places;
  const galleries = isTicked('gallery')
    ? []
    : [gallery, ...projectRoots.flatMap((root) => absolute(root) ?? [])].filter(
        (folder) =>
          isFolder(folder) &&
          walk(folder).files.some((file) => basename(file).toLowerCase() !== MADE_MARKER),
      );
  const places: readonly (readonly [OfferKey, string])[] = [
    ['data', dataDir],
    ['engines', enginesDir],
    ['models', modelsRoot],
  ];
  const others = places
    .filter(([key, folder]) => !isTicked(key) && isFolder(folder))
    .map(([, folder]) => folder)
    .filter((folder) => holdsOther(folder, [MADE_MARKER]));
  return [...galleries, ...others];
};

/** Takes the ticked row's `place` out: whole when marked, else the recorded files below it and the folders they leave empty. */
export const removePlace = (offer: Offer, item: OfferItem, place: Place, scope: Scope): void => {
  const keep = [
    ...scope.staying.flatMap((other) => other.places.map((one) => one.folder)),
    ...scope.held,
  ].filter((one) => isBelow(place.folder, one) || same(place.folder, one));
  if (place.marked) {
    removeEntry(place.folder, keep, scope.failed, scope.freed);
    return;
  }
  const guarded = guardedFor(offer, item.key);
  const hold = [...keep, ...guarded];
  // a recorded path behind a link or junction lies in a folder the row does not hold: it is never reached
  for (const path of item.paths.filter(
    (one) => isBelow(place.folder, one) && !isIn(one, guarded) && !crossesLink(place.folder, one),
  )) {
    if (removeEntry(path, hold, scope.failed, scope.freed)) pruneUp(path, place.folder, hold);
  }
};

/** Removes a folder Onart made that holds nothing but its marker (a root the studio made and never filled). */
export const dropEmptyMade = (folder: string): void => {
  if (!isFolder(folder) || !isMarked(folder) || holdsOther(folder, [MADE_MARKER])) return;
  rmSync(join(folder, MADE_MARKER), { force: true });
  try {
    rmdirSync(folder);
  } catch {
    // not empty after all: it stays
  }
};

/** What `kept` and the unmarked remains say stayed, once the ticked rows are gone. */
export const stayedAfter = (
  offer: Offer,
  ticked: readonly OfferItem[],
  scope: Pick<Scope, 'failed' | 'held'>,
): Stayed[] => {
  const { failed } = scope;
  const keptItems = offer.items.filter(
    (item) => item.key !== 'program' && !ticked.includes(item) && existsSync(item.where),
  );
  const kept = keptItems.map((item): Stayed => ({
    kind: 'kept',
    row: item.key,
    folder: item.where,
  }));
  // a folder of his no row offered, which a ticked row's folder kept around it
  const held = scope.held
    .filter(
      (folder) => !keptItems.some((item) => item.places.some((one) => isIn(folder, [one.folder]))),
    )
    .filter((folder) =>
      ticked.some((item) => item.places.some((one) => isBelow(one.folder, folder))),
    )
    .map((folder): Stayed => ({ kind: 'others', row: 'others', folder }));
  // a folder that failed inside another failed folder is named by the outer one
  const outermost = [...failed].filter(
    (folder) => ![...failed].some((other) => isBelow(other, folder)),
  );
  const left = ticked.flatMap((item): Stayed[] => {
    const inPlace = (folder: string): boolean =>
      item.places.some((place) => isIn(folder, [place.folder]));
    const failures = outermost.filter(inPlace);
    const others = item.places
      .filter((place) => !place.marked && existsSync(place.folder))
      .filter((place) => !failures.some((folder) => isIn(folder, [place.folder])));
    return [
      ...failures.map((folder): Stayed => ({ kind: 'failed', row: item.key, folder })),
      ...others.map((place): Stayed => ({ kind: 'others', row: item.key, folder: place.folder })),
    ];
  });
  return [...kept, ...held, ...left];
};

/** Takes the pointer to the data folder and the empty folder above it, once the data folder is gone; returns what that folder says. */
export const dropDataTrail = (offer: Offer): Stayed[] => {
  const { install, dataDir } = offer.places;
  if (existsSync(dataDir)) return [];
  rmSync(join(install, POINTER_FILE), { force: true });
  const parent = dirname(dataDir);
  try {
    rmdirSync(parent); // a plain removal: only an empty folder goes
    return [];
  } catch {
    const shared = offer.items.some(
      (item) => item.key !== 'data' && holdsAny(parent, [item.where]) && existsSync(item.where),
    );
    return existsSync(parent) && !shared ? [{ kind: 'others', row: 'others', folder: parent }] : [];
  }
};

/**
 * The finish page's record of what stayed: UTF-16 with a byte order mark, three lines to a record (kind, row, folder). When
 * `freed` (bytes the removal took away) is above zero the first record is `freed`, its second line the kilobytes (rounded up, as
 * the page's list counts) and its third empty; a run that measured nothing writes no such record.
 */
export const stayedText = (stayed: readonly Stayed[], freed = 0): Buffer =>
  Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(
      [
        ...(freed > 0 ? ['freed', String(Math.ceil(freed / 1024)), ''] : []),
        ...stayed.flatMap((one) => [one.kind, one.row, one.folder.replace(/[\r\n]+/g, ' ')]),
      ]
        .map((line) => `${line}\r\n`)
        .join(''),
      'utf16le',
    ),
  ]);
