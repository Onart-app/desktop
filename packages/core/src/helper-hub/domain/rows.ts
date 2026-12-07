import { HelperIdSchema } from '@onart/contracts';

import { imagePath, licenseClassField, needsKeyField, providerOfUrl } from '../../hub/index.ts';
import { entryFiles, isSeveralFiles } from './files.ts';
import { kindsSharing, pickRefusal, runnerOfFile } from './kinds.ts';

import type { HelperEntry, LocalHelperFile } from './entry.ts';
import type { KeySet, ThumbIndex } from '../../hub/index.ts';
import type {
  HelperId,
  HelperPicture,
  HelperReason,
  HelperRow,
  HelperRunner,
  HubFileState,
  Provider,
} from '@onart/contracts';

// The rows: the sources' entries merged, the files of the folders laid over them. A known file placed by hand is that row (one
// card, no delete); an unknown one is a local row. Pure.

/** The last segment of a path, lower case: what a hand-placed file shares with a known one when its hash is not read. */
const baseOf = (file: string): string => (file.split(/[\\/]/).at(-1) ?? file).toLowerCase();

/** The text fields a merge fills from a later source when the first one lacks them. */
const FILLED = [
  'author',
  'architecture',
  'scale',
  'date',
  'description',
  'bytes',
  'sha256',
  'page',
  'pictures',
  'fetch',
  'reason',
  'detail',
  'gated',
] as const;

/** `first` with what it lacks taken from `later`: a licence the first does not state or calls unknown reads as the later one's (a hash names one file whoever lists it). */
function filled(first: HelperEntry, later: HelperEntry): HelperEntry {
  const merged: Record<string, unknown> = { ...first };
  for (const key of FILLED) {
    merged[key] ??= later[key];
  }
  const unstated = first.license === undefined || first.license.toLowerCase() === 'unknown';
  return {
    ...(merged as unknown as HelperEntry),
    license: unstated ? (later.license ?? first.license) : first.license,
    tags: first.tags.length > 0 ? first.tags : later.tags,
  };
}

/** Whether two entries of one kind are one file: the same hash, or, where either has none, the same file name and no hash that tells them apart. */
const sameFile = (a: HelperEntry, b: HelperEntry): boolean =>
  a.kind === b.kind &&
  (a.sha256 !== undefined && b.sha256 !== undefined
    ? a.sha256 === b.sha256
    : baseOf(a.file) === baseOf(b.file));

/**
 * One entry per file, in the order the sources are given (the first source of a file wins its name; later ones only fill what it
 * lacks). A listing without a hash (a Hugging Face repo) is the same file as an entry of the same name.
 */
export function mergeEntries(entries: readonly HelperEntry[]): HelperEntry[] {
  const kept: HelperEntry[] = [];
  for (const entry of entries) {
    const at = kept.findIndex((have) => sameFile(have, entry));
    const have = kept[at];
    if (have === undefined) {
      kept.push(entry);
    } else {
      kept[at] = filled(have, entry);
    }
  }
  return kept;
}

/** What the rows are built from. */
export interface RowInputs {
  /** Every source's entries, the seed first. */
  readonly entries: readonly HelperEntry[];
  readonly local: readonly LocalHelperFile[];
  /** Whether the studio can prove this file is its own download (an origin names it, or its hash is one the seed pins). */
  readonly owned: (file: LocalHelperFile) => boolean;
  /** The studio's picture index: an example picture registered here is served by `/hub/images`. */
  readonly thumbs: ThumbIndex;
  /** The row's place on the download chain. */
  readonly queued: (
    id: HelperId,
  ) => Extract<HubFileState, { state: 'queued' | 'downloading' }> | undefined;
  /** Whether a source's token is stored: a gated Hugging Face repo's row carries `needsKey` until it is. */
  readonly keySet?: KeySet | undefined;
  /** Whether the running engine has the node a runner needs (absent: it has every one); a file whose runner it lacks is `engine-unreadable`. */
  readonly engineRuns?: ((runner: HelperRunner) => boolean) | undefined;
  /**
   * Where the engine reads a file of a model of several files from (a folder under a root and a path under it, as `entryFiles` names them;
   * those files lie outside the scanned folders): the placed file when it is whole (the pinned size), else `undefined`. Absent: none is placed.
   */
  readonly placed?: ((folder: string, file: string) => LocalHelperFile | undefined) | undefined;
}

/** A picture address as the studio serves it: registered in the index, with its `/hub/images` path. */
const served = (thumbs: ThumbIndex, url: string) => ({
  thumb: imagePath(thumbs.register(url)),
  original: url,
});

/** The examples of an entry as the page shows them, each side registered in the picture index. */
export const picturesOf = (entry: HelperEntry, thumbs: ThumbIndex): HelperPicture[] =>
  (entry.pictures ?? []).map((picture) => ({
    after: served(thumbs, picture.after),
    ...(picture.before === undefined ? {} : { before: served(thumbs, picture.before) }),
    ...(picture.caption === undefined ? {} : { caption: picture.caption }),
  }));

/** The card's picture: the result of the entry's first before-and-after pair, else its first single picture. */
const cardPicture = (entry: HelperEntry, thumbs: ThumbIndex): { thumb?: string } => {
  const first =
    entry.pictures?.find((picture) => picture.before !== undefined) ?? entry.pictures?.[0];
  return first === undefined ? {} : { thumb: served(thumbs, first.after).thumb };
};

/** Whether `file` is the file `entry` names, its kind aside: the same hash, else (its hash not read) the same name and size. */
const isEntryFile = (entry: HelperEntry, file: LocalHelperFile): boolean =>
  file.sha256 !== undefined && entry.sha256 !== undefined
    ? file.sha256 === entry.sha256
    : baseOf(file.file) === baseOf(entry.file) &&
      (entry.bytes === undefined || entry.bytes === file.bytes);

/** The local file that is this entry: the same hash, else (its hash not read) the same name and size. */
function localOf(
  entry: HelperEntry,
  local: readonly LocalHelperFile[],
): LocalHelperFile | undefined {
  return local.find((file) => file.kind === entry.kind && isEntryFile(entry, file));
}

/**
 * The files of the scanned folders with each file's kind decided, so a folder two kinds read is listed once: a file an entry of a kind
 * that shares the folder names (a ×1 model's entry is a restorer's) is that kind's; any other file keeps the kind that scanned it.
 */
export const kindLocalFiles = (
  files: readonly LocalHelperFile[],
  entries: readonly HelperEntry[],
): LocalHelperFile[] =>
  files.map((file) => {
    const sharing = kindsSharing(file.kind);
    const entry = entries.find((one) => sharing.includes(one.kind) && isEntryFile(one, file));
    return entry === undefined ? file : { ...file, kind: entry.kind };
  });

/** An ISO date or time as the contract's time, or `undefined` for a text that is no date. */
const timeOf = (iso: string | undefined): string | undefined => {
  const time = iso === undefined ? Number.NaN : Date.parse(iso);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
};

/** The entry of a file nothing lists: a row of its own, named by its file. */
const localEntry = (file: LocalHelperFile): HelperEntry => ({
  kind: file.kind,
  file: file.file,
  name: baseOf(file.file).replace(/\.[^.]+$/, ''),
  source: 'local',
  tags: [],
  bytes: file.bytes,
  sha256: file.sha256,
});

/**
 * Where the list that names the entry comes from: its source (an OpenModelDB upscaler whose file sits on GitHub is OpenModelDB's), and for
 * a seed row the host of its page, else Hugging Face's, the host of every file the studio pins that no page names.
 */
const providerOfEntry = (entry: HelperEntry): Provider =>
  entry.source === 'seed' ? (providerOfUrl(entry.page) ?? 'huggingface') : entry.source;

/** The `needsKey` field of an entry from a gated Hugging Face repo, as every catalog says it. */
const needsKeyOf = (entry: HelperEntry, keySet: KeySet | undefined) =>
  needsKeyField(
    {
      id: entry.fetch !== undefined && 'repo' in entry.fetch ? entry.fetch.repo : '',
      gated: entry.gated === true,
    },
    keySet,
  );

/** The optional facts a source wrote, as row fields: a fact it did not write is no key. */
const factsOf = (entry: HelperEntry) => ({
  ...(entry.author === undefined ? {} : { author: entry.author }),
  ...(entry.license === undefined ? {} : { license: entry.license }),
  ...licenseClassField(entry.license),
  ...(entry.scale === undefined ? {} : { scale: entry.scale }),
  ...(entry.architecture === undefined ? {} : { architecture: entry.architecture }),
  ...(entry.page === undefined ? {} : { page: entry.page }),
  ...(entry.detail === undefined ? {} : { detail: entry.detail }),
  ...(entry.activationMb === undefined ? {} : { activationMb: entry.activationMb }),
});

/** The facts a row takes from its entry or else from the file on disk: the date, the size (of all its files) and the hash (of the primary). */
const measuresOf = (entry: HelperEntry, local: LocalHelperFile | undefined) => {
  const date = timeOf(entry.date);
  const primary = entry.bytes ?? local?.bytes;
  const bytes =
    primary === undefined
      ? undefined
      : primary + (entry.companions ?? []).reduce((sum, companion) => sum + companion.bytes, 0);
  const sha256 = entry.sha256 ?? local?.sha256;
  return {
    ...(date === undefined ? {} : { date }),
    ...(bytes === undefined || bytes <= 0 ? {} : { bytes }),
    ...(sha256 === undefined ? {} : { sha256 }),
  };
};

/** Where a row's files stand: how many of them lie placed, which are absent, and whether any is not the studio's own download. */
interface Placement {
  /** The primary file, where it lies; for a row of one file, the file the row is. */
  readonly local: LocalHelperFile | undefined;
  readonly whole: boolean;
  readonly some: boolean;
  readonly byHand: boolean;
  /** The roles whose file is not placed while another is. */
  readonly absent: readonly string[];
}

/** Whether a placed file is the studio's own download in a root it may write: any other is by hand. */
const isOwn = (inputs: RowInputs, file: LocalHelperFile): boolean =>
  inputs.owned(file) && !file.readOnly;

/** Where the files of a model of several files lie: each is found where the engine reads it, one stat per root. */
function severalPlacement(entry: HelperEntry, inputs: RowInputs): Placement {
  const found = entryFiles(entry).map((file) => ({
    file,
    at: inputs.placed?.(file.folder, file.file),
  }));
  const placed = found.flatMap(({ at }) => (at === undefined ? [] : [at]));
  const absent = found.flatMap(({ file, at }) => (at === undefined ? [file.role] : []));
  return {
    local: found[0]?.at,
    whole: absent.length === 0,
    some: placed.length > 0,
    byHand: placed.some((file) => !isOwn(inputs, file)),
    absent: placed.length > 0 ? absent : [],
  };
}

/** Where the one file of a row lies, or that it is missing. */
const singlePlacement = (local: LocalHelperFile | undefined, inputs: RowInputs): Placement => ({
  local,
  whole: local !== undefined,
  some: local !== undefined,
  byHand: local !== undefined && !isOwn(inputs, local),
  absent: [],
});

/** Where the row stands: here (by hand unless the studio proved every file its own), on the download chain, or missing. */
const stateOf = (
  placement: Placement,
  file: string,
  queued: () => HubFileState | undefined,
): HubFileState =>
  placement.whole
    ? { state: 'present', name: file, ...(placement.byHand ? { byHand: true as const } : {}) }
    : (queued() ?? { state: 'missing' });

/** The companions of an entry as a row lists them, each in its role's folder. */
const companionsOf = (entry: HelperEntry) =>
  entryFiles(entry)
    .filter((file) => !file.primary)
    .map(({ role, folder, file, bytes, sha256 }) => ({
      role,
      folder,
      file,
      bytes: bytes ?? 0,
      sha256: sha256 ?? '',
    }));

/**
 * Why the row cannot be installed or run: its source's reason, else a file its runner cannot read where it lies, else that nothing
 * says where to download it (a file here needs no source).
 */
const reasonOf = (
  entry: HelperEntry,
  local: LocalHelperFile | undefined,
  file: string,
  runnable: boolean,
) =>
  entry.reason ??
  pickRefusal(entry.kind, file) ??
  (runnable ? undefined : 'engine-unreadable') ??
  (entry.fetch === undefined && local === undefined ? 'no-direct-file' : undefined);

/** Whether the running engine has what `runner` needs (every runner when the inputs say nothing of the engine). */
const engineRuns = (inputs: RowInputs, runner: HelperRunner): boolean =>
  inputs.engineRuns?.(runner) ?? true;

/** The `detail` of an unreadable row that its source gave none for: the architecture the engine cannot run. */
const unreadableDetail = (entry: HelperEntry, reason: HelperReason | undefined) =>
  reason === 'engine-unreadable' && entry.detail === undefined && entry.architecture !== undefined
    ? { detail: entry.architecture }
    : {};

/** The fields of a row that has files beside its primary one: the companions, and the roles absent while another file is placed. */
const severalFields = (entry: HelperEntry, placement: Placement) => ({
  ...((entry.companions?.length ?? 0) > 0 ? { companions: companionsOf(entry) } : {}),
  ...(placement.absent.length > 0 ? { absent: [...placement.absent] } : {}),
});

/**
 * One row of an entry and the local file that is it, when there is one (a model of several files has none from the scan: its files are
 * found where the engine reads them); `undefined` for an id the contract refuses.
 */
function rowOf(
  entry: HelperEntry,
  local: LocalHelperFile | undefined,
  inputs: RowInputs,
): HelperRow | undefined {
  const several = isSeveralFiles(entry);
  const placement = several ? severalPlacement(entry, inputs) : singlePlacement(local, inputs);
  const file = several ? entry.file : (local?.file ?? entry.file);
  const id = HelperIdSchema.safeParse(`${entry.kind}:${file}`);
  if (!id.success) {
    return undefined;
  }
  const state = stateOf(placement, file, () => inputs.queued(id.data));
  const runner = runnerOfFile(entry.kind, file, entry.runner, entry.architecture);
  const reason = reasonOf(entry, placement.local, file, engineRuns(inputs, runner));
  return {
    id: id.data,
    kind: entry.kind,
    name: entry.name,
    file,
    runner,
    ...factsOf(entry),
    ...unreadableDetail(entry, reason),
    ...cardPicture(entry, inputs.thumbs),
    tags: [...entry.tags],
    ...measuresOf(entry, placement.local),
    ...severalFields(entry, placement),
    source: entry.source,
    provider: providerOfEntry(entry),
    state,
    crown: entry.crown === true,
    advised: entry.crown === true || entry.advised === true,
    removable: placement.some && placement.local?.readOnly !== true,
    ...(reason === undefined ? {} : { reason }),
    ...needsKeyOf(entry, inputs.keySet),
  };
}

/** Every row: the merged entries with the folder's files laid over them, then the files nothing lists. */
export function buildRows(inputs: RowInputs): HelperRow[] {
  const taken = new Set<LocalHelperFile>();
  const rows: HelperRow[] = [];
  for (const entry of mergeEntries(inputs.entries)) {
    const local = isSeveralFiles(entry)
      ? undefined
      : localOf(
          entry,
          inputs.local.filter((file) => !taken.has(file)),
        );
    if (local !== undefined) {
      taken.add(local);
    }
    const row = rowOf(entry, local, inputs);
    if (row !== undefined) {
      rows.push(row);
    }
  }
  for (const file of inputs.local.filter((one) => !taken.has(one))) {
    const row = rowOf(localEntry(file), file, inputs);
    if (row !== undefined) {
      rows.push(row);
    }
  }
  return rows;
}
