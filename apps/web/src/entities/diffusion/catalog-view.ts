import { language, w } from '../../shared/i18n/index.ts';
import { causeWord, needsEngineUpdate } from './cause-words.ts';
import {
  actsShown,
  failureLine,
  fitHint,
  fitCard,
  fitReading,
  formatGb,
  hiddenFact,
  hubFetchFact,
  hubEmptyKind,
  hubImageUrl,
  ownerPictureUrl,
  INSTALLED_SLOT,
  listCount,
  makerWord,
  modelNoun,
  NO_SLOT,
  refusedBy,
} from '../../shared/lib/index.ts';
import { crownMark, fitMark } from '../../shared/ui/index.ts';
import { ownerFacts } from './facts.ts';
import { hubFacts, hubMarks, hubStats } from './hub-view.ts';
import { localFacts } from './local-view.ts';
import { refusalMark, unverifiedMark } from './marks.ts';

import type {
  DiffusionCatalog,
  DiffusionEntry,
  DiffusionHub,
  DiffusionLocal,
  Provider,
} from '@onart/contracts';
import type {
  EmptyKind,
  FitCard,
  FitReading,
  ListCut,
  SlotContext,
  SlotView,
} from '../../shared/lib/index.ts';
import type { CatalogFact, CatalogStats, HeadMark, IconName } from '../../shared/ui/index.ts';

/** What a row's words depend on besides the row: the PC the judgement was made for. */
export type CatalogContext = FitReading;

/** The context of an answer's first page. */
export const catalogContext = (catalog: Pick<DiffusionCatalog, 'gpu' | 'ramMb'>): CatalogContext =>
  fitReading(catalog);

/** What the card draws of a row beside its action: the objects stay the same while the row and the PC do not change, so a page appended draws no card again. */
export interface RowView {
  stats: CatalogStats;
  /** The icons after the name: the crown, how the model runs here, why it cannot yet (a template not built, a file of his own whose header was not read). */
  marks: readonly HeadMark[];
  facts: readonly CatalogFact[];
  /** The 256 px picture's URL, or undefined for the placeholder. */
  thumb: string | undefined;
  /** The 256 px picture of the owner of the model card's repo (Hugging Face), shown when the model has none of its own. */
  ownerThumb: string | undefined;
  /** Where the model's list comes from: the card's logo. */
  provider: Provider;
}

/** The modes a model offers as tags: the glyph of the mode's door in the parameters panel, its short word and its full name for the tooltip. A mode this app does not know reads as its name. */
const modes = (): Readonly<Record<string, { icon: IconName; text: string; hint: string }>> => {
  const t = w().web.entities.diffusion.modes;
  return {
    t2i: { icon: 'mode-text', text: t.t2i.text, hint: t.t2i.hint },
    edit: { icon: 'edit', text: w().web.shared.lib.hubWords.editTag, hint: t.edit.hint },
    ref: { icon: 'ref-inspire', text: t.ref.text, hint: t.ref.hint },
    img2img: { icon: 'image', text: t.img2img.text, hint: t.img2img.hint },
    inpaint: { icon: 'edit-area', text: t.inpaint.text, hint: w().common.areaEditKind },
  };
};

/** What the model can do, as tags from slot `from` on. */
const modeFacts = (entry: DiffusionEntry, from: number): CatalogFact[] =>
  entry.modes.map((mode, at) => {
    const known = modes()[mode] ?? { icon: 'mode-text' as const, text: mode, hint: mode };
    return { ...known, slot: from + at };
  });

/** The mark of a file of his own that cannot run: a part or a format is a quiet note, a family the engine waits for its update mark, anything else an unread header. */
const localRefusalMark = (local: DiffusionLocal, reason: string): HeadMark =>
  refusalMark(
    local.refusal === 'engine' ? 'engine' : local.refusal === undefined ? 'unread' : 'quiet',
    reason,
  );

/** The marks of a row: the studio's pick for this PC (the crown), then one status icon: why a template cannot be built yet, why a file of his own or a Hugging Face repo cannot run, else how the model fits this PC; a model not from the index that has never drawn here adds «не перевірено». */
function marksOf(
  entry: DiffusionEntry,
  fitText: string | undefined,
  card: FitCard | undefined,
): HeadMark[] {
  if (entry.hub !== undefined) {
    return hubMarks(entry, entry.hub, { text: fitText, card });
  }
  if (entry.unbuilt !== undefined) {
    if (entry.local !== undefined) {
      return [localRefusalMark(entry.local, causeWord(entry.cause))];
    }
    return needsEngineUpdate(entry.cause)
      ? [{ icon: 'engine-update', label: causeWord(entry.cause), tone: 'warn' }]
      : [
          {
            icon: 'unbuilt',
            label: w().web.entities.diffusion.row.unbuilt(causeWord(entry.cause)),
            tone: 'quiet',
          },
        ];
  }
  return [
    ...crownMark(entry.suggested === true),
    ...fitMark(entry.fit, fitText, card),
    ...(entry.local?.verified === false || entry.verified === false ? [unverifiedMark()] : []),
  ];
}

/** The tags of a model file of his own: the folder it lies in (its tooltip says what the folder means), then what its header told — the family it runs on and the architecture it names. An unread header leaves the folder alone. */
function localFactsOf(entry: DiffusionEntry, local: DiffusionLocal): CatalogFact[] {
  const t = w().web.entities.diffusion.row;
  const facts = localFacts(local, entry.unbuilt === undefined);
  const whole = local.folder === 'checkpoints';
  return [
    {
      icon: 'folder',
      text: facts.folder,
      hint: whole ? t.folderWhole(facts.folder) : t.folderPart(facts.folder),
      slot: 1,
    },
    ...(local.familyFrom === 'none'
      ? []
      : [
          {
            icon: 'model-diffusion',
            text: facts.family,
            hint: t.family(facts.family, facts.how),
            slot: 2,
          } as const,
        ]),
    ...(facts.own === undefined
      ? []
      : [
          {
            icon: 'architecture',
            text: facts.own,
            hint: w().web.entities.llm.row.architecture(facts.own),
            slot: 3,
          } as const,
        ]),
  ];
}

/**
 * The tags of a row, each an icon and its word, in this order: the parameter count, the maker, the licence word, the release date (`catalog.date`; its hover is the full date) and the modes; a missing parameter count or date leaves its
 * column empty. A template not built into a model has its maker alone; a model file of his own the folder and what its header told.
 */
function factsOf(entry: DiffusionEntry): CatalogFact[] {
  if (entry.hub !== undefined) {
    return hubFacts(entry, entry.hub, modeFacts(entry, 5));
  }
  if (entry.local !== undefined) {
    return localFactsOf(entry, entry.local);
  }
  if (entry.unbuilt !== undefined) {
    return [
      {
        icon: 'developer',
        text: makerWord(entry.maker),
        hint: w().web.entities.diffusion.row.maker(makerWord(entry.maker)),
        slot: 2,
      },
    ];
  }
  return [
    ...(entry.params === undefined
      ? []
      : [
          {
            icon: 'params',
            text: entry.params,
            hint: w().web.entities.llm.row.params(entry.params),
            slot: 1,
          } as const,
        ]),
    ...ownerFacts(entry),
    ...modeFacts(entry, 5),
  ];
}

const VIEWS = new WeakMap<DiffusionEntry, { key: string; view: RowView }>();

/**
 * The words of one row: its marks (how the model runs here: the tooltip names the numbers) and its tags. Remembered by the row object and the PC it was judged for: a refetch that kept a row gives its card the same
 * objects.
 */
export function rowView(entry: DiffusionEntry, ctx: CatalogContext): RowView {
  const key = `${language.value}/${String(ctx.gpuTotalMb)}/${String(ctx.ramMb)}`;
  const known = VIEWS.get(entry);
  if (known?.key === key) {
    return known.view;
  }
  const hint = fitHint(entry.fit);
  const card = fitCard(entry.fit, { needMb: entry.needMb, ...ctx });
  const view: RowView = {
    stats: entry.hub === undefined ? {} : hubStats(entry.hub),
    marks: marksOf(entry, hint, card),
    facts: factsOf(entry),
    thumb: entry.thumb === undefined ? undefined : hubImageUrl(entry.thumb, { w: 256 }),
    ownerThumb: entry.card === undefined ? undefined : ownerPictureUrl(entry.card, { w: 256 }),
    provider: entry.provider,
  };
  VIEWS.set(entry, { key, view });
  return view;
}

/** What a row's slot says: the white check, the download with the size still to fetch, or × while it runs. */
export interface RowSlot extends SlotView {
  /** The size column: what the download fetches, or the whole set once it is here. */
  size: string;
}

/** The slot of a Hugging Face repo's row: one that runs installs by one press (the size is the whole set its file takes); any other is read only. */
function hubSlot(
  hub: DiffusionHub,
  bytes: number,
  device: Pick<SlotContext, 'phone' | 'door'>,
): RowSlot {
  const size = hub.state === 'runs' ? formatGb(bytes) : '';
  if (hub.state !== 'runs' || hub.revision === undefined || !actsShown(device)) {
    return { ...NO_SLOT, size };
  }
  return {
    word: null,
    title: undefined,
    action: 'download',
    label: w().common.withSize(w().common.install, size),
    running: false,
    size,
    refused: refusedBy(device),
  };
}

/** What the session knows of a row's download beyond the catalog's own word: «у черзі» / «42%» of the file listing, and whether it failed. */
export interface RowProgress {
  /** «у черзі», «42%», «не вдалося»…: the model's group word in the file listing; null when there is none. */
  word: string | null;
  /** The studio's reason for the last failure of a file of this model, in Ukrainian; undefined without one. */
  failure?: string | undefined;
}

/**
 * The trailing slot and the size column of a row: complete → the white check and the size of the set; queued or downloading →
 * the word and × («Зупинити завантаження»); else the install icon «Встановити (16,9GB)» with only the size still to fetch (a shared
 * encoder already on disk is not counted), «не вдалося» after a failure; a Hugging Face repo that runs offers the same icon, and the press installs it. A red row keeps its download (the user: «поставити можна будь-яку»).
 * A phone gets the check alone and no actions, unless it has a `door` for them: open, it acts as the PC; shut, the buttons stand refused with the door's reason.
 */
export function rowSlot(
  entry: DiffusionEntry,
  progress: RowProgress | undefined,
  device: Pick<SlotContext, 'phone' | 'door'>,
): RowSlot {
  if (entry.hub !== undefined) {
    return hubSlot(entry.hub, entry.bytes, device);
  }
  if (entry.unbuilt !== undefined) {
    // no files, nothing to install; a file of his own that cannot run still says its size
    return { ...NO_SLOT, size: entry.local === undefined ? '' : formatGb(entry.bytes) };
  }
  const word = progress?.word ?? null;
  const size = formatGb(entry.missingBytes);
  if (isRunning(entry, word)) {
    return {
      ...NO_SLOT,
      ...cancelOf(device),
      word,
      size,
      running: true,
      refused: refusedBy(device),
    };
  }
  if (entry.installed === 'complete') {
    return { ...INSTALLED_SLOT, size: formatGb(entry.bytes) };
  }
  if (!actsShown(device)) {
    return { ...NO_SLOT, size };
  }
  const failure = progress?.failure;
  return {
    word: failure === undefined ? null : w().web.entities.diffusion.slot.failed,
    title: failure,
    action: 'download',
    label: w().common.withSize(w().common.install, size),
    running: false,
    size,
    refused: refusedBy(device),
  };
}

/** Whether the model’s files are queued or on their way: the catalog says so, or the file listing’s word does. */
const isRunning = (entry: DiffusionEntry, word: string | null): boolean =>
  entry.installed === 'downloading' ||
  word === w().web.entities.diffusion.slot.queued ||
  word?.endsWith('%') === true;

/** The × that stops the queue, or nothing on a phone that has no door for it. */
const cancelOf = (
  device: Pick<SlotContext, 'phone' | 'door'>,
): Pick<SlotView, 'action' | 'label'> =>
  actsShown(device)
    ? { action: 'cancel', label: w().common.stopDownload }
    : { action: null, label: '' };

/**
 * The catalog's status line: how many rows match and how many the filters keep out, how the list of
 * Hugging Face repos stands when it is not fresh («Без мережі | список від 12:05»), a missing GPU reading (the engine's template pin is no word of a list).
 */
export function catalogStatus(
  catalog: Pick<DiffusionCatalog, 'total' | 'hidden' | 'gpu' | 'fetch'>,
  whole?: number,
): string[] {
  const { fetch } = catalog;
  return [
    listCount({ n: catalog.total, whole }, modelNoun),
    ...hiddenFact(catalog.hidden),
    ...(fetch === undefined || fetch.state === 'fresh' ? [] : hubFetchFact(fetch, new Date())),
    ...(catalog.gpu === null ? [w().web.entities.diffusion.row.noGpu] : []),
  ];
}

/** The last failure of any file of the model `id` among the session's failures (keys `target/role/variant`), in Ukrainian; undefined without one. */
export function failureOf(
  failures: Readonly<Record<string, { reason: string }>>,
  id: string,
): string | undefined {
  const found = Object.entries(failures).find(([key]) => key.startsWith(`${id}/`));
  return found === undefined ? undefined : failureLine(found[1].reason);
}

/**
 * Which empty state the «Моделі зображень» catalog draws when it has no rows (`hubEmptyKind` over `answered`, the first page's presence, and the user's `cuts`). The page carries no
 * freshness (the catalog is the studio's own data), so a catalog that answered with no rows while the user cut nothing (no text, no tag, not «Лише встановлені») is one the studio
 * could not fill from the network: the network's empty state, with its retry. Any other kind stands.
 */
export function diffusionEmptyKind(
  answered: boolean,
  count: number,
  cuts: readonly ListCut[],
): EmptyKind {
  const kind = hubEmptyKind(answered ? {} : undefined, count, cuts);
  return answered && count === 0 && kind === 'none' && cuts.length === 0 ? 'network' : kind;
}
