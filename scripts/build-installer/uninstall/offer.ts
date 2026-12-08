/**
 * What the uninstaller offers to remove, and the removal of what the user ticked: the one script behind the uninstall wizard's
 * list page. The installer ships this folder as `resources\uninstall` and `uninstall-page.nsh` runs `offer.ts` with the bundled
 * `node.exe`; it imports nothing beyond `node:` and its own folder, so Node runs it straight from the install folder.
 *
 *   node offer.ts list  --install <dir> --out <file>
 *   node offer.ts apply --install <dir> --keys-file <file> --result <file>
 *   node offer.ts stop  --install <dir> [--log <file>]
 *
 * `list` writes the rows (a UTF-16 file with a byte order mark, which NSIS reads); `apply` computes the rows again and removes
 * exactly the offered rows whose key is ticked, never a path it was handed, and writes what stayed and the bytes it took away for the finish page. The five
 * rows (`rows.ts`), in order: the program (the install folder, removed by name by the uninstaller itself), the gallery (the
 * gallery's folder and every project folder outside it), the data folder (it holds the studio's database), the engines' folder and
 * the models' folder.
 *
 * A folder that holds the marker Onart writes into a folder it made goes whole. A folder without it loses only what Onart's own
 * records name: the frames the database lists, the engine's install record and work mark, the llama.cpp marker, and the downloads
 * whose sha256 the origin tables and the catalog's pins vouch for. A row never reaches the place of a row that stays, a link or
 * junction is removed and never followed, and a row another copy of Onart lists itself in is never removed.
 * Exit codes: 0 done, 1 refused or failed (the message on stderr). The process always ends by an explicit exit, never by waiting
 * for its event loop to drain.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { absolute, isBelow, isIn, weigh } from './files.ts';
import {
  ENGINES_ROOT_RECORD,
  MODELS_ROOT_RECORD,
  STUDIO_DATABASE,
  otherCopies,
  placesOf,
  readOrigins,
} from './records.ts';
import {
  depthOf,
  dropDataTrail,
  dropEmptyMade,
  dropRecords,
  heldFolders,
  removePlace,
  stayedAfter,
  stayedText,
} from './remove.ts';
import { draftsOf } from './rows.ts';
import { stopInstall } from './stop.ts';

import type { Applied, Stayed } from './remove.ts';
import type { Env, Places } from './records.ts';
import type { Draft, Offer, OfferItem, Seen, Weigher } from './rows.ts';

export type { Env } from './records.ts';
export type { Applied, Stayed } from './remove.ts';
export type { Offer, OfferItem } from './rows.ts';
export { stayedText } from './remove.ts';

/** How the offer is made: what the page's list needs, or what the removal needs. */
export interface OfferOptions {
  /**
   * The time the counting of all rows may take, in milliseconds: a row that runs past its share says so (`partial`) and the page
   * shows its size as a lower bound. Absent: the rows are counted whole. `false`: nothing is counted (the removal).
   */
  readonly counting?: { readonly budgetMs: number } | false;
  /** Whether the engine's checkout files are read to prove them unchanged (the removal does; the page's count does not). */
  readonly verify?: boolean;
}

/** The most one row's counting may take, and the least it is given once the whole budget is spent. */
const ROW_COUNT_MS = 1500;
const ROW_COUNT_MIN_MS = 200;
/** The time the page's counting of all rows may take together. */
const COUNT_BUDGET_MS = 6000;

/** The weigher for `counting`: each row gets at most {@link ROW_COUNT_MS}, and what is left of the budget when it starts. */
const weigherOf = (counting: OfferOptions['counting']): Weigher => {
  if (counting === false) {
    return (paths) => ({ bytes: 0, count: paths.length, partial: false });
  }
  if (counting === undefined) return (paths, skip) => weigh(paths, Infinity, skip);
  const end = Date.now() + counting.budgetMs;
  return (paths, skip) => {
    const now = Date.now();
    return weigh(paths, Math.max(now + ROW_COUNT_MIN_MS, Math.min(end, now + ROW_COUNT_MS)), skip);
  };
};

/** The places of every row but `draft` that lie inside the place `folder`: the rows own them, so this row's count leaves them out. */
const nestedIn = (drafts: readonly Draft[], draft: Draft, folder: string): string[] =>
  drafts
    .filter((other) => other !== draft)
    .flatMap((other) => other.places.map((place) => place.folder))
    .filter((other) => isBelow(folder, other));

/** The row with its weight: its marked places weighed without the places of other rows, its unmarked ones by their files. */
const weighed = (seen: Seen, drafts: readonly Draft[], draft: Draft): OfferItem => {
  const parts = [
    ...draft.places
      .filter((place) => place.marked)
      .map((place) => seen.weighing([place.folder], nestedIn(drafts, draft, place.folder))),
    ...(draft.paths.length > 0 ? [seen.weighing(draft.paths, [])] : []),
  ];
  return {
    ...draft,
    bytes: parts.reduce((sum, part) => sum + part.bytes, 0),
    count: parts.reduce((sum, part) => sum + part.count, 0),
    partial: parts.some((part) => part.partial),
  };
};

/** Everything the page can offer for the install folder `install`; `scriptDir` holds `pinned-sha256.json`. */
export const offerOf = async (
  install: string,
  env: Env,
  scriptDir: string = import.meta.dirname,
  options: OfferOptions = {},
): Promise<Offer | undefined> => {
  const base = placesOf(install, env);
  if (base === undefined) return undefined;
  const origins = await readOrigins(join(base.dataDir, STUDIO_DATABASE));
  const places: Places = { ...base, projectRoots: origins.projectRoots };
  const engineSharers = otherCopies(
    places.config,
    [places.enginesDir, dirname(places.engineHome)],
    ENGINES_ROOT_RECORD,
  );
  const modelUsers = [
    ...engineSharers,
    ...otherCopies(places.config, [places.modelsRoot], MODELS_ROOT_RECORD),
  ];
  const seen: Seen = {
    places,
    origins,
    scriptDir,
    engineSharers,
    modelUsers,
    weighing: weigherOf(options.counting),
    verify: options.verify ?? true,
  };
  const drafts = draftsOf(seen);
  return {
    places,
    items: drafts.map((draft) => weighed(seen, drafts, draft)),
    sharedEngines: engineSharers.length > 0,
    sharedModels: modelUsers.length > 0,
  };
};

/** The fields of a row in the page's file, one per line, in this order. */
export const ROW_FIELDS = 8;

/**
 * The rows as the installer's page reads them: a UTF-16 text with a byte order mark, {@link ROW_FIELDS} lines to a row (the key,
 * its size in KB, its file count, the folder of the copy that keeps it, its folder, `1` when the size is a lower bound, `1` when
 * the folder holds no marker, the engines' names), the lines NSIS reads one by one.
 */
export const rowsText = (items: readonly OfferItem[]): Buffer => {
  const lines = items.flatMap((item) =>
    [
      item.key,
      String(Math.ceil(item.bytes / 1024)),
      String(item.count),
      item.keptBy ?? '',
      item.where,
      item.partial ? '1' : '',
      item.unmarked ? '1' : '',
      item.names,
    ].map((cell) => cell.replace(/[\r\n]+/g, ' ')),
  );
  return Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(lines.map((line) => `${line}\r\n`).join(''), 'utf16le'),
  ]);
};

/** The ticked keys of a file the page wrote: one a line, UTF-16 with a byte order mark (NSIS) or plain UTF-8. */
export const keysOf = (bytes: Buffer): string[] =>
  (bytes[0] === 0xff && bytes[1] === 0xfe
    ? bytes.subarray(2).toString('utf16le')
    : bytes.toString('utf8')
  )
    .split(/\r?\n/)
    .filter((line) => line !== '');

/**
 * Removes the offered rows whose key is in `keys`, except the program (the uninstaller takes it by name) and a row another copy
 * keeps. The rows are computed again here, with each checkout file proved unchanged by its bytes; a key that is not an offered row
 * removes nothing. A row's removal never touches the place of a row that stays, however it lies in it, nor the gallery and project
 * folders of his that no row offers. Returns the keys removed and what stayed.
 */
export const applyOffer = async (
  install: string,
  env: Env,
  keys: readonly string[],
  scriptDir?: string,
): Promise<Applied> => removeTicked(await removalOffer(install, env, scriptDir), keys);

/** The offer as the removal computes it: nothing counted, each checkout file proved unchanged by its bytes. */
export const removalOffer = (
  install: string,
  env: Env,
  scriptDir?: string,
): Promise<Offer | undefined> =>
  offerOf(install, env, scriptDir, { counting: false, verify: true });

/**
 * The removal of {@link applyOffer} over an offer made by {@link removalOffer}. `onStart` hears, before anything goes, what stays if
 * the run is cut short (every ticked folder as not wholly removed), so the finish page of a run stopped midway says nothing false.
 */
export const removeTicked = (
  offer: Offer | undefined,
  keys: readonly string[],
  onStart?: (stayed: readonly Stayed[]) => void,
): Applied => {
  if (offer === undefined) return { removed: [], freed: 0, stayed: [] };
  const ticked = offer.items
    .filter(
      (item) => keys.includes(item.key) && item.key !== 'program' && item.keptBy === undefined,
    )
    .sort((a, b) => depthOf(b.where) - depthOf(a.where));
  const staying = offer.items.filter((item) => !ticked.includes(item));
  const held = heldFolders(offer, ticked);
  // until the removal ends, every ticked folder counts as not wholly removed: a run cut short leaves the finish page true
  const pending = new Set(ticked.flatMap((item) => item.places.map((place) => place.folder)));
  onStart?.(stayedAfter(offer, ticked, { failed: pending, held }));
  const failed = new Set<string>();
  const freed = { bytes: 0 };
  for (const item of ticked) {
    for (const place of item.places) {
      removePlace(offer, item, place, { staying, held, failed, freed });
    }
  }
  const removed = ticked.map((item) => item.key);
  // with no row ticked only the program goes, by the uninstaller's own hand: not even an empty folder Onart made
  if (removed.length === 0) {
    return { removed, freed: 0, stayed: stayedAfter(offer, ticked, { failed, held }) };
  }
  dropRecords(offer, removed);
  const { gallery, enginesDir, modelsRoot, projectRoots } = offer.places;
  // a project folder the database names by a relative path names nothing we may touch
  const projects = projectRoots.flatMap((root) => absolute(root) ?? []);
  for (const folder of [gallery, enginesDir, modelsRoot, ...projects]) {
    // a folder in the place of a row that stays (or the place itself) is never touched, empty and marked or not
    if (!staying.some((item) => item.places.some((place) => isIn(folder, [place.folder])))) {
      dropEmptyMade(folder);
    }
  }
  const trail = removed.includes('data') ? dropDataTrail(offer) : [];
  return {
    removed,
    freed: freed.bytes,
    stayed: [...stayedAfter(offer, ticked, { failed, held }), ...trail],
  };
};

/**
 * The `stop` command: stops this install's studio and the programs of its folder. What it could not stop is written to `log` (one
 * reason a line; a stop that worked removes the file) and thrown, for stderr and the exit code.
 */
const stopCommand = (install: string, log: string | undefined): string => {
  const stopped = stopInstall(install, process.env, [process.pid, process.ppid]);
  if (log !== undefined) {
    if (stopped.stopped) rmSync(log, { force: true });
    else writeFileSync(log, `${stopped.left.join('\n')}\n`);
  }
  if (!stopped.stopped) throw new Error(stopped.left.join('; '));
  return '';
};

/** The command line: `list`, `apply` or `stop`; returns what the run says on stdout. */
const main = async (): Promise<string> => {
  const [command, ...rest] = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const at = rest.indexOf(`--${name}`);
    return at === -1 ? undefined : rest[at + 1];
  };
  const install = flag('install');
  if (install === undefined || !isAbsolute(install)) {
    throw new Error('--install <absolute folder> is needed');
  }
  if (command === 'list') {
    const out = flag('out');
    if (out === undefined) throw new Error('--out <file> is needed');
    const offer = await offerOf(install, process.env, undefined, {
      counting: { budgetMs: COUNT_BUDGET_MS },
      verify: false,
    });
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, rowsText(offer?.items ?? []));
    return '';
  }
  if (command === 'apply') {
    const keysFile = flag('keys-file');
    const keys = keysFile === undefined ? [] : keysOf(readFileSync(keysFile));
    const result = flag('result');
    const say = (stayed: readonly Stayed[], freed?: number): void => {
      if (result === undefined) return;
      mkdirSync(dirname(result), { recursive: true });
      writeFileSync(result, stayedText(stayed, freed));
    };
    // what stays if the run is cut short (a time limit, a failure) is written first, with no size freed (none is measured yet);
    // what stayed in the end, with the bytes that really went, over it
    const done = removeTicked(await removalOffer(install, process.env), keys, (stayed) => {
      say(stayed);
    });
    say(done.stayed, done.freed);
    return `${done.removed.join('\n')}\n`;
  }
  if (command === 'stop') {
    return stopCommand(install, flag('log'));
  }
  throw new Error('usage: offer.ts list|apply|stop --install <folder> …');
};

/**
 * Says `text` on the stream `fd` and ends the process with `code`. The write is a plain synchronous one, so no stream object is
 * left holding the pipe the installer reads, and the exit is explicit: the uninstaller never waits on a handle this script forgot.
 */
const finish = (code: number, fd: 1 | 2, text: string): never => {
  try {
    if (text !== '') writeSync(fd, text);
  } catch {
    // a closed or full pipe loses only the log line; the work is done and the exit code says how it went
  }
  process.exit(code);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    finish(0, 1, await main());
  } catch (error) {
    finish(1, 2, `${error instanceof Error ? error.message : String(error)}\n`);
  }
}
