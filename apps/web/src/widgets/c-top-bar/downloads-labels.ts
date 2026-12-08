import { w } from '../../shared/i18n/index.ts';
import { downloadFileKey, parseHelperId } from '@onart/contracts';

import {
  actFailureLine,
  actFileName,
  canRetry,
  downloadKey,
  ENDED_WORDS,
  ownerFigure,
  ownerKey,
} from '../../entities/downloads/index.ts';
import { targetName } from '../../entities/model-files/index.ts';
import {
  etaText,
  failureLine,
  fileCount,
  formatFileSize,
  formatPercent,
  formatProgress,
  formatRate,
  roleWord,
} from '../../shared/lib/index.ts';
import { NOTIFICATIONS_WORDS } from './notifications-labels.ts';

import type { DownloadTotals } from '../../entities/downloads/index.ts';
import type {
  ActiveDownload,
  DownloadLeftover,
  FailedDownload,
  HelperKind,
} from '@onart/contracts';

/** What the words of a download depend on besides the file. */
export interface DownloadContext {
  /** The names of the models, by id (`models.list`); a target with no name here is shown by its id or its fixed name. */
  names: Readonly<Record<string, string>>;
  /** Bytes a second now; null while unknown. */
  rate: number | null;
  /** The bytes stood still for a while ({@link isStalled}): the speed says so instead of staying silent. */
  stalled: boolean;
  /** The device may stop downloads (the PC; another device sees them). */
  canCancel: boolean;
  /** The device may end an act (the app's update, the engine's install, llama.cpp's install) and so stop its files: this PC only. */
  canStopActs: boolean;
  /** The owners (`ownerKey`) whose rows are unfolded into their files. */
  open: ReadonlySet<string>;
  /** The files that failed, as the studio keeps them: each is a row of its own with a retry and a dismiss, after the queue. */
  failed: readonly FailedDownload[];
  /** The `.part` files of stopped downloads: each is a «Зупинено» row with «Продовжити» and a delete, last in the list. */
  leftovers: readonly DownloadLeftover[];
}

/** What a row of the downloads list is: where it stands in the order of the list, and so what its acts are. */
export type DownloadRowKind = 'running' | 'queued' | 'failed' | 'stopped' | 'file';

/** What a row of the downloads list shows. */
export interface DownloadRow {
  key: string;
  kind: DownloadRowKind;
  /** Line 1: the model and its role (the whole name is the row's tooltip). */
  name: string;
  /** Line 2: the state and its facts, each part after a thin vertical rule. */
  facts: string[];
  /** The loading bar under both lines (a fraction 0..1); only the running row has one. */
  bar: number | null;
  /** The row is a model with several files: which way it stands, or null for a row that does not unfold. */
  fold: 'open' | 'shut' | null;
  /** The rows an open group unfolds into; empty when shut and on every other row. */
  children: DownloadRow[];
  /** The label of the row's ×, which stops the download; absent when the row has none (another device, a file inside a model). */
  stop?: string;
  /** The label of the row's ↻: «Спробувати знову» (failed) or «Продовжити» (stopped); absent for a file that cannot be queued again and on another device. */
  retry?: string;
  /** The row's second act: «Прибрати» (a failure leaves the list) or the bin «Видалити» (the `.part` goes, after a question). */
  remove?: { label: string; icon: 'close' | 'trash' };
}

/** The kinds of helper models in the word the row ends its name with («InSPyReNet base, вирізка фону»). */
const HELPER_KIND_WORDS: Readonly<Record<HelperKind, string>> = {
  get upscaler() {
    return w().common.upscale.toLowerCase();
  },
  get cutout() {
    return w().common.cutout.toLowerCase();
  },
  get restorer() {
    return w().common.restorer.toLowerCase();
  },
  get 'preview-decoder'() {
    return w().web.shared.lib.engineWords.previewDecoderName.toLowerCase();
  },
};

/** A file of any of the three lists the popover shows. */
type AnyFile = ActiveDownload | FailedDownload | DownloadLeftover;

/** The last part of a path or an id (`hf\owner\repo\x.safetensors`, `owner/repo`). */
const lastSegment = (name: string): string => name.split(/[\\/]/).at(-1) ?? name;

/** The file's name without its extension: only a file inside an unfolded repo is told apart by it. */
const stemOf = (name: string): string =>
  lastSegment(name).replace(/\.[A-Za-z0-9]{1,12}$/, '') || lastSegment(name);

/** The role's word, or undefined for a role the studio has no word for. */
function knownRoleWord(role: string): string | undefined {
  const word = roleWord(role);
  return word === role ? undefined : word;
}

/**
 * The words that follow a LoRA's name: «LoRA для Qwen-Image 2.1», or «LoRA» while the model it was queued for is not known. The model is
 * named by the studio's name for it (`modelName`, which reaches a model that is only being downloaded), else the name `models.list` gives,
 * and by its id only when neither knows it.
 */
const loraWord = (
  file: { model?: string | undefined; modelName?: string | undefined },
  names: DownloadContext['names'],
): string =>
  file.model === undefined
    ? w().common.lora
    : w().web.widgets.cTopBar.downloads.loraFor({
        lora: w().common.lora,
        model: file.modelName ?? targetName(file.model, names),
      });

/**
 * The name of what a file belongs to, as every row says it (the one owner of a name): a model of «Моделі зображень» by its name, a
 * post-processing model by its fixed name, a helper model, a LoRA and an assistant by the `title` their catalog shows and the word of
 * their kind, an act's file (the update, the engine, llama.cpp) by the words of its label. Without `title` (an event of an older studio) a repo's last
 * segment or a helper's id; a node class or a file's stem is never a name.
 */
function ownerName(file: AnyFile, names: DownloadContext['names']): string {
  if ('label' in file) {
    return actFileName(file);
  }
  switch (file.catalog) {
    case 'models':
      return file.modelName ?? targetName(file.target, names);
    case 'helpers':
      return `${file.title ?? file.id}, ${HELPER_KIND_WORDS[parseHelperId(file.id).kind]}`;
    case 'loras':
      return `${file.title ?? lastSegment(file.repo)}, ${loraWord(file, names)}`;
    default:
      return `${file.title ?? lastSegment(file.repo)}, ${w().common.assistant.toLowerCase()}`;
  }
}

/** The name of a file that ended without its file: a model's file says its part too («Qwen-Image 2.1, кодувальник тексту»), except the model itself. */
function endedName(
  file: FailedDownload | DownloadLeftover,
  names: DownloadContext['names'],
): string {
  const owner = ownerName(file, names);
  const part = file.catalog === 'models' ? knownRoleWord(file.role) : undefined;
  return part === undefined || part === w().common.modelNoun ? owner : `${owner}, ${part}`;
}

/** The words for the speed: «48MB/s», «стоїть» when the bytes stand still, nothing while it is unknown. */
function speedWord(rate: number | null, stalled: boolean): string[] {
  if (stalled) {
    return [w().web.widgets.cTopBar.downloads.stalled];
  }
  return rate === null ? [] : [formatRate(rate)];
}

/** A word with its first letter capital: a file inside a model is named by its role alone («Кодувальник тексту»). */
const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * The row of one file inside an unfolded owner: a model's file by its role's word (a role with none shows the model's name alone), another
 * repo's or an act's by the file's own name, which tells it from the others of its owner (an act's owner row already says its first file in the words of
 * its label, so a child never says the owner again); it has no acts, the owner's row stops them all. The file says its own percent, as a file slot does.
 */
function describeFile(file: ActiveDownload, owner: string): DownloadRow {
  const part = file.catalog === 'models' ? knownRoleWord(file.role) : stemOf(file.name);
  return {
    key: downloadKey(file),
    kind: 'file',
    name: part === undefined ? owner : capital(part),
    facts:
      file.state === 'downloading'
        ? [formatPercent(file.percent), formatProgress(file.received, file.total)]
        : [w().web.widgets.cTopBar.queue.waiting, formatFileSize(file.total)],
    bar: null,
    fold: null,
    children: [],
  };
}

/**
 * The row of one owner (a model, a repo, a helper model, an act) with all its files: the one whose file runs shows the owner's percent and bytes
 * (the studio's `run`, as given) and the speed with the bar under both lines, one that waits says «У черзі» and its size. A row of several files
 * unfolds into them (`context.open`); its × stops them all (an act's, on this PC only).
 */
function describeOwner(
  files: readonly ActiveDownload[],
  running: boolean,
  context: DownloadContext,
): DownloadRow {
  const [first] = files;
  if (first === undefined) {
    throw new Error('an owner row needs a file');
  }
  const key = ownerKey(first);
  const owner = ownerName(first, context.names);
  const { received, total, percent } = ownerFigure(files);
  const canStop = 'label' in first ? context.canStopActs : context.canCancel;
  const unfolds = files.length > 1;
  const open = unfolds && context.open.has(key);
  return {
    key,
    kind: running ? 'running' : 'queued',
    name: owner,
    facts: running
      ? [
          formatPercent(percent),
          formatProgress(received, total),
          ...speedWord(context.rate, context.stalled),
        ]
      : [w().web.widgets.cTopBar.queue.waiting, formatFileSize(total)],
    bar: running ? percent / 100 : null,
    fold: unfolds ? (open ? 'open' : 'shut') : null,
    children: open ? files.map((file) => describeFile(file, owner)) : [],
    ...(canStop ? { stop: w().common.stopDownload } : {}),
  };
}

/** The row key of a file that ended without its file: the kind of row and the file's identity, so a failure and a leftover of one file never share a key. */
export const endedKey = (
  kind: 'failed' | 'leftover',
  file: FailedDownload | DownloadLeftover,
): string => `${kind}\u0000${downloadFileKey(file)}`;

/**
 * The row of a file that failed: «Не вдалося» and the reason written out, ↻ «Спробувати знову» (none for a file that cannot be queued again) and
 * «Прибрати», which only drops the row; the acts are the PC's (queueing a file again and the dismiss are PC-only calls).
 */
function describeFailed(failed: FailedDownload, context: DownloadContext): DownloadRow {
  const repo = 'repo' in failed ? failed.repo : undefined;
  return {
    key: endedKey('failed', failed),
    kind: 'failed',
    name: endedName(failed, context.names),
    facts: [
      NOTIFICATIONS_WORDS.failed,
      'label' in failed
        ? actFailureLine(failed.catalog, failed.error.reason)
        : failureLine(failed.error.reason, repo),
    ],
    bar: null,
    fold: null,
    children: [],
    ...(context.canCancel
      ? {
          ...(canRetry(failed) ? { retry: w().common.retry } : {}),
          remove: { label: NOTIFICATIONS_WORDS.remove, icon: 'close' as const },
        }
      : {}),
  };
}

/**
 * The row of the `.part` of a stopped download: «Зупинено» and the bytes it holds of the whole («5,3 з 13,6GB», or «5,3GB» while the whole size is not
 * known), ↻ «Продовжити» (none for a file that cannot be queued again) and the bin «Видалити»; the acts are the PC's.
 */
function describeStopped(leftover: DownloadLeftover, context: DownloadContext): DownloadRow {
  return {
    key: endedKey('leftover', leftover),
    kind: 'stopped',
    name: endedName(leftover, context.names),
    facts: [
      w().web.widgets.cTopBar.downloads.stopped,
      // the finished parts of a split set say how many of its parts they are
      ...('parts' in leftover
        ? [w().web.widgets.cTopBar.downloads.setParts(leftover.parts, leftover.of)]
        : []),
      'total' in leftover
        ? formatProgress(leftover.received, leftover.total)
        : formatFileSize(leftover.received),
    ],
    bar: null,
    fold: null,
    children: [],
    ...(context.canCancel
      ? {
          ...(canRetry(leftover) ? { retry: ENDED_WORDS.resume } : {}),
          remove: { label: ENDED_WORDS.delete, icon: 'trash' as const },
        }
      : {}),
  };
}

/** The files of the list by owner, in the order the chain takes the owners. */
function byOwner(files: readonly ActiveDownload[]): ActiveDownload[][] {
  const owners = new Map<string, ActiveDownload[]>();
  for (const file of files) {
    const key = ownerKey(file);
    owners.set(key, [...(owners.get(key) ?? []), file]);
  }
  return [...owners.values()];
}

/**
 * The rows of the one list, in its order: the owner whose file runs, the queued owners in the order the chain takes them, the files that
 * failed, then the stopped ones (`.part` files with no download). One row per model, repo or helper model on the chain, one per ended file.
 */
export function downloadRows(
  files: readonly ActiveDownload[],
  context: DownloadContext,
): DownloadRow[] {
  const owners = byOwner(files);
  const running = owners.find((owner) => owner.some((file) => file.state === 'downloading'));
  return [
    ...(running === undefined ? [] : [describeOwner(running, true, context)]),
    ...owners
      .filter((owner) => owner !== running)
      .map((owner) => describeOwner(owner, false, context)),
    ...context.failed.map((failed) => describeFailed(failed, context)),
    ...context.leftovers.map((leftover) => describeStopped(leftover, context)),
  ];
}

/** The tooltip of the downloads icon: «Завантажується 3 файли | 48MB/s | ≈ 7m» («стоїть» for the speed when the bytes stand still), or «Завантаження» with nothing to download. */
export function downloadsTip(
  totals: DownloadTotals,
  rate: number | null,
  stalled: boolean,
): string {
  if (totals.files === 0) {
    return w().web.entities.workspace.look.icons.download;
  }
  const eta = etaText(totals.remaining, rate);
  return [
    w().web.widgets.cTopBar.downloads.running(fileCount(totals.files)),
    ...speedWord(rate, stalled),
    ...(stalled || eta === null ? [] : [eta]),
  ].join(' | ');
}
