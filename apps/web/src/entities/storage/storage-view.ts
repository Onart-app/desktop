import { f, w } from '../../shared/i18n/index.ts';

import type { IconName } from '../../shared/ui/index.ts';
import type {
  StorageDrive,
  StorageItem,
  StorageKind,
  StorageLock,
  StoragePlace,
  StorageUsage,
} from '@onart/contracts';

/** The free room is short when less than this share of the drive (one in this many) is free. */
const SHORT_ONE_IN = 10;

/** The filter of the section's list: every row, or a group of kinds. */
const DISK_FILTERS = ['all', 'models', 'engine', 'project', 'cache'] as const;
/** One choice of the filter. */
export type DiskFilter = (typeof DISK_FILTERS)[number];

/** The kinds of the model files; the filter «Моделі» holds them. */
const MODEL_KINDS: readonly StorageKind[] = ['diffusion', 'lora', 'llm', 'helper'];

/** The icon of each kind, in the list's lead cell where a row has no tick and in the read-only group. */
export const KIND_ICONS: Readonly<Record<StorageKind, IconName>> = {
  diffusion: 'model-diffusion',
  lora: 'lora',
  llm: 'llm',
  helper: 'model-other',
  engine: 'engine',
  project: 'project',
  cache: 'clean',
  trash: 'trash',
};

/** The name of a kind as the legend and a row's second line say it. */
export const kindName = (kind: StorageKind): string => w().web.entities.storage.kinds[kind];

/** What Onart's own files take, in bytes: the kinds' own bytes (the read-only places are not Onart's). */
const onartBytes = (usage: StorageUsage): number =>
  usage.kinds.reduce((sum, one) => sum + one.bytes, 0);

/** The drive that holds most of Onart's bytes, or null when no drive holds any. */
export function headDrive(usage: StorageUsage): StorageDrive | null {
  let best: StorageDrive | null = null;
  for (const drive of usage.drives) {
    if (drive.onartBytes > (best?.onartBytes ?? 0)) {
      best = drive;
    }
  }
  return best;
}

/** Whether the drive has less than a tenth free; a drive that does not answer is never short. */
function isShort(drive: StorageDrive | null): boolean {
  const free = drive?.freeBytes ?? null;
  const total = drive?.totalBytes ?? null;
  return free !== null && total !== null && free * SHORT_ONE_IN < total;
}

/** One kind's share of Onart's bytes, for the bar and its legend. */
export interface KindShare {
  kind: StorageKind;
  bytes: number;
  /** 0 to 1 of Onart's bytes. */
  share: number;
}

/** The kinds that take bytes, in the kinds' order, each with its share of Onart's total. */
function kindShares(usage: StorageUsage): KindShare[] {
  const total = onartBytes(usage);
  return usage.kinds
    .filter((one) => one.bytes > 0)
    .map((one) => ({
      kind: one.kind,
      bytes: one.bytes,
      share: total === 0 ? 0 : one.bytes / total,
    }));
}

/**
 * One drive as a whole bar: its parts add up to its total. `answered` is false when the OS gave no total or free (no bar then, only Onart's own bytes).
 * `onart` is what Onart's writable places take, `readOnly` what its read-only places take (a lighter shade of Onart's part), `other` what the drive holds besides, `free` what is left.
 * The shares are 0 to 1 of the total and sum to 1 with an answered drive.
 */
export interface WholeDrive {
  drive: string;
  answered: boolean;
  /** A place on the drive is still counted: Onart's part grows and the other files' part is not told apart yet. */
  counting: boolean;
  total: number;
  onart: number;
  readOnly: number;
  other: number;
  free: number;
  shares: { onart: number; readOnly: number; other: number; free: number };
}

/** What the read-only places hold on each drive, in bytes. */
function readOnlyByDrive(usage: StorageUsage): Map<string, number> {
  const bytes = new Map<string, number>();
  for (const place of usage.places) {
    if (place.readOnly) {
      bytes.set(place.drive, (bytes.get(place.drive) ?? 0) + (place.bytes ?? 0));
    }
  }
  return bytes;
}

/** One drive's parts, clamped so none is negative and they never add to more than the total (an Onart figure that outruns what the OS says is used yields). */
function wholeDriveOf(drive: StorageDrive, readOnlyBytes: number): WholeDrive {
  const { totalBytes, freeBytes } = drive;
  if (totalBytes === null || freeBytes === null) {
    const none = { onart: 0, readOnly: 0, other: 0, free: 0 };
    return {
      drive: drive.drive,
      answered: false,
      counting: drive.counting,
      total: 0,
      onart: drive.onartBytes,
      readOnly: readOnlyBytes,
      other: 0,
      free: 0,
      shares: none,
    };
  }
  const free = Math.min(freeBytes, totalBytes);
  const used = totalBytes - free;
  const onart = Math.min(drive.onartBytes, used);
  const readOnly = Math.min(readOnlyBytes, used - onart);
  const other = used - onart - readOnly;
  const share = (bytes: number): number => (totalBytes === 0 ? 0 : bytes / totalBytes);
  return {
    drive: drive.drive,
    answered: true,
    counting: drive.counting,
    total: totalBytes,
    onart,
    readOnly,
    other,
    free,
    shares: {
      onart: share(onart),
      readOnly: share(readOnly),
      other: share(other),
      free: share(free),
    },
  };
}

/** Every drive Onart uses as a whole bar, the drive with most of Onart's bytes first (a tie keeps the studio's order). */
export function wholeDrivesOf(usage: StorageUsage): WholeDrive[] {
  const readOnly = readOnlyByDrive(usage);
  return usage.drives
    .filter(
      (drive) => drive.onartBytes > 0 || (readOnly.get(drive.drive) ?? 0) > 0 || drive.counting,
    )
    .map((drive) => wholeDriveOf(drive, readOnly.get(drive.drive) ?? 0))
    .sort((a, b) => b.onart - a.onart);
}

/** The head of the section and the top bar's window: what Onart takes, on which drive, whether that drive is short and the bar's shares. */
export interface DiskHead {
  /** The first count has not ended and one runs (or the studio has not answered): the figure reads «Рахується…» and the list waits. */
  counting: boolean;
  /** There is no count and none runs (the first one failed or never started): the figure reads «Не пораховано». */
  notCounted: boolean;
  onart: number;
  drive: StorageDrive | null;
  /** Less than a tenth of the head drive is free: the warning mark. */
  short: boolean;
  shares: KindShare[];
  /** Every drive Onart uses as one bar of the whole drive, the head drive first. */
  drives: WholeDrive[];
}

/**
 * The head of the usage; `undefined` (the studio has not answered) and a usage with no count yet while a count runs are `counting`;
 * a usage with no count and none running is `notCounted` (its first count failed or never started).
 */
export function headOf(usage: StorageUsage | undefined): DiskHead {
  if (usage === undefined) {
    return {
      counting: true,
      notCounted: false,
      onart: 0,
      drive: null,
      short: false,
      shares: [],
      drives: [],
    };
  }
  const drive = headDrive(usage);
  const noCount = usage.measuredAt === null;
  return {
    counting: noCount && usage.counting,
    notCounted: noCount && !usage.counting,
    onart: onartBytes(usage),
    drive,
    short: isShort(drive),
    shares: kindShares(usage),
    drives: wholeDrivesOf(usage),
  };
}

/** What can be freed without choosing a file: the engine builds not in force and the trashes. */
export interface Freeable {
  builds: StorageItem[];
  buildBytes: number;
  trashBytes: number;
  /** The builds' and the trashes' bytes together. */
  total: number;
}

/** The engine builds that may go (`free` says `engine-build`) and the trash rows, with their bytes. */
export function freeableOf(items: readonly StorageItem[]): Freeable {
  const builds = items.filter((item) => item.free?.via === 'engine-build');
  const buildBytes = builds.reduce((sum, item) => sum + item.bytes, 0);
  const trashBytes = items
    .filter((item) => item.lock === 'trash')
    .reduce((sum, item) => sum + item.bytes, 0);
  return { builds, buildBytes, trashBytes, total: buildBytes + trashBytes };
}

/** When the oldest frame of any trash went in, or null with no trash that says it. */
export function oldestTrash(usage: StorageUsage): number | null {
  const times = usage.places
    .filter((place) => place.kind === 'trash' && !place.readOnly && place.oldestAt !== undefined)
    .map((place) => Date.parse(place.oldestAt ?? ''));
  return times.length === 0 ? null : Math.min(...times);
}

/** Whether a row belongs to a choice of the filter. */
const inFilter = (item: StorageItem, filter: DiskFilter): boolean =>
  filter === 'all' ||
  (filter === 'models' ? MODEL_KINDS.includes(item.kind) : item.kind === filter);

/** The rows of a filter, the largest first (a tie by name, so the order is stable between counts). */
export function rowsOf(items: readonly StorageItem[], filter: DiskFilter): StorageItem[] {
  return items
    .filter((item) => inFilter(item, filter))
    .sort((a, b) => b.bytes - a.bytes || a.label.localeCompare(b.label));
}

/** The choices of the filter to draw: «Усе» and every group with a row; with only «Усе» left, none (a filter of one choice is not drawn). */
export function filtersOf(items: readonly StorageItem[]): DiskFilter[] {
  const shown = DISK_FILTERS.filter(
    (filter) => filter === 'all' || items.some((item) => inFilter(item, filter)),
  );
  return shown.length > 1 ? shown : [];
}

/** The read-only places and what they weigh; none when the studio reads nothing it may not change. */
export interface ReadOnlyGroup {
  places: StoragePlace[];
  bytes: number;
}

/** The places the studio only reads, the largest first. */
export function readOnlyOf(usage: StorageUsage): ReadOnlyGroup {
  const places = usage.places
    .filter((place) => place.readOnly)
    .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0));
  return { places, bytes: places.reduce((sum, place) => sum + (place.bytes ?? 0), 0) };
}

/** Whether a row can be ticked: it has a delete (`free`) and the device is the PC. */
export const isTickable = (item: StorageItem, pc: boolean): boolean =>
  pc && item.free !== undefined;

/** The words of a row's lock. */
export function lockWord(lock: StorageLock): string {
  const words = w().web.entities.storage.locks;
  const table: Record<StorageLock, string> = {
    'in-use': words.inUse,
    updating: words.updating,
    'self-cleaning': words.selfCleaning,
    trash: words.trash,
    'no-owner': words.noOwner,
  };
  return table[lock];
}

/** What the drive's free room says at the head's right; null while the drive does not answer. */
export function freeLine(drive: StorageDrive | null): string | null {
  const free = drive?.freeBytes ?? null;
  return drive === null || free === null
    ? null
    : w().web.entities.storage.driveFree(drive.drive, f().gb(free));
}

/**
 * What the drive keeps free after the downloads still need `remaining` bytes: `short` when that leaves less than a tenth of the drive. `null` with nothing to
 * download or a drive that does not answer. The free room never reads below zero.
 */
export function afterDownloads(
  drive: StorageDrive | null,
  remaining: number,
): { left: number; short: boolean } | null {
  const free = drive?.freeBytes ?? null;
  const total = drive?.totalBytes ?? null;
  if (free === null || total === null || remaining <= 0) {
    return null;
  }
  const left = Math.max(0, free - remaining);
  return { left, short: left * SHORT_ONE_IN < total };
}
