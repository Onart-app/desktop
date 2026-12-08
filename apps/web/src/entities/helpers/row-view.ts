import { language, w } from '../../shared/i18n/index.ts';
import {
  fileKey,
  formatFileSize,
  modelsFetchFact,
  hubFileSlot,
  hubImageUrl,
  licenseCells,
  licenseFact,
  releaseFact,
} from '../../shared/lib/index.ts';
import { crownMark } from '../../shared/ui/index.ts';
import { decoderFits } from './decoder-fits.ts';
import { KIND_ICONS, reasonWord, subjectHint, subjectWords, taskHint, taskWords } from './words.ts';

import type { DetailFacts, SlotContext } from '../../shared/lib/index.ts';
import type { CatalogFact, CatalogRow, HeadMark } from '../../shared/ui/index.ts';
import type { HelperRow } from '@onart/contracts';

/** What a row's words depend on besides the row: the device and the session's failed downloads. */
export type HelperContext = SlotContext & {
  /** The sources are out of reach: a picture the studio has not kept cannot come, so a card asks for none (its icon stands) rather than fail a request. */
  offline?: boolean | undefined;
};

/** The licence of a row as every catalog says it: the word of its class, its code in the hover; an unnamed licence reads as unverified. */
const licenseOf = (row: HelperRow) =>
  licenseFact(
    row.license ?? w().web.entities.helpers.row.unspecifiedLicense,
    row.licenseClass ?? 'unknown',
  );

/** How many subjects the card names; the hover names them all. */
const SUBJECTS_SHOWN = 2;

/** The pictures a model is for as a fact: the first subjects in words, every one in the hover; none when its tags name no subject. */
function subjectCells(row: HelperRow): CatalogFact[] {
  const words = subjectWords(row.tags);
  return words.length === 0
    ? []
    : [
        {
          icon: 'image',
          text: words.slice(0, SUBJECTS_SHOWN).join(', '),
          hint: `${subjectHint()}: ${words.join(', ')}`,
          slot: 2,
        },
      ];
}

/** The fit of a preview decoder as a fact in the subject's place: «Для: Qwen-Image, FLUX Krea» (the installed models it serves), else its family's word; none for a row that is no decoder. */
function fitCells(row: HelperRow): CatalogFact[] {
  const text = decoderFits(row);
  return text === undefined ? [] : [{ icon: 'model-diffusion', text, hint: text, slot: 2 }];
}

/** The tasks a card names; the hover names them all. */
const TASKS_SHOWN = 2;

/** What the model fixes («відновлення, шум») as a fact in its own place; none when its tags name no task. */
function taskCells(row: HelperRow): CatalogFact[] {
  const words = taskWords(row.tags);
  return words.length === 0
    ? []
    : [
        {
          icon: 'fixes',
          text: words.slice(0, TASKS_SHOWN).join(', '),
          hint: `${taskHint()}: ${words.join(', ')}`,
          slot: 5,
        },
      ];
}

/** The tags of a card, each an icon and its word, in this order: ×scale, what pictures the model is for (a decoder: which models it fits), the licence word, the release date and what it fixes; a missing one takes no room. */
function factsOf(row: HelperRow): CatalogFact[] {
  const release = releaseFact(row.date);
  return [
    ...(row.scale === undefined
      ? []
      : [
          {
            icon: 'upscale',
            text: `×${String(row.scale)}`,
            hint: w().web.entities.helpers.row.scale(String(row.scale)),
            slot: 1,
          } as const,
        ]),
    ...subjectCells(row),
    ...fitCells(row),
    ...licenseCells(licenseOf(row), 3),
    ...(release === undefined
      ? []
      : [{ icon: 'released', text: release.text, hint: release.hint, slot: 4 } as const]),
    ...taskCells(row),
  ];
}

/**
 * The files a model of several files lacks while its own model file is here, by name: what an interrupted install left. A row that
 * lacks its model file reads as not installed, whatever file it shares with another row (the 7B beside the 3B's VAE).
 */
const absentFiles = (row: HelperRow): string[] => {
  const beside = row.companions ?? [];
  const lacking = row.absent ?? [];
  return lacking.every((role) => beside.some((one) => one.role === role))
    ? lacking.flatMap((role) => beside.find((one) => one.role === role)?.file ?? [])
    : [];
};

/** The marks of a card: the crown (a mark, never a choice), the part a half-installed model lacks and, for a row that cannot be installed, why — one quiet icon each. */
function marksOf(row: HelperRow): HeadMark[] {
  const lacking = absentFiles(row);
  return [
    ...crownMark(row.advised),
    ...(lacking.length === 0
      ? []
      : [
          {
            icon: 'unbuilt',
            label: w().web.entities.helpers.row.absent(lacking.join(', ')),
            tone: 'quiet',
          } as const,
        ]),
    ...(row.reason === undefined
      ? []
      : [
          {
            icon: 'unbuilt',
            label: w().web.entities.diffusion.row.unbuilt(reasonWord(row.reason, row.detail)),
            tone: 'quiet',
          } as const,
        ]),
  ];
}

const VIEWS = new WeakMap<HelperRow, { key: string; card: CatalogRow }>();

/** What a remembered card depends on besides its row: the device, its door and the failure of its file. */
const cardKey = (ctx: HelperContext, failure: string | undefined): string =>
  [language.value, ctx.phone, ctx.door?.open, ctx.door?.reason, ctx.offline, failure]
    .map(String)
    .join('/');

/**
 * The card of one row: its marks (the crown, why it cannot be installed), ×scale, what pictures it is for, the licence word, the date and what it fixes, the size and the slot (the download
 * button, «у черзі», «42%», the check; none for a row with a reason, which has no file to fetch, and none on another device). The card never says whether the file is
 * the pick: the cell of its kind does. Remembered by the row object and its context, so a refetch that kept a row gives the same card.
 */
export function helperCard(row: HelperRow, ctx: HelperContext): CatalogRow {
  const failure = ctx.failures[fileKey(row.id, row.file)];
  const key = cardKey(ctx, failure?.reason);
  const known = VIEWS.get(row);
  if (known?.key === key) {
    return known.card;
  }
  const slot = hubFileSlot(
    row.id,
    { path: row.file, bytes: row.bytes ?? 0, state: row.state },
    row.reason !== undefined,
    { ...ctx, needsKey: row.needsKey, keyLocked: row.keyLocked },
  );
  const card: CatalogRow = {
    id: row.id,
    name: row.name,
    title: row.file,
    facts: factsOf(row),
    marks: marksOf(row),
    word: slot.word,
    hint: slot.title,
    // a download button always names a size: a model whose size is not known says «?», and its name says why
    size:
      row.bytes === undefined
        ? w().web.entities.helpers.row.sizeUnknown.mark
        : formatFileSize(row.bytes),
    action: slot.action,
    refused: slot.refused,
    ...(slot.locked === true ? { locked: true as const } : {}),
    label:
      row.bytes === undefined && slot.action === 'download'
        ? w().common.withSize(
            slot.word === null ? w().common.download : w().common.retry,
            w().web.entities.helpers.row.sizeUnknown.hint,
          )
        : slot.label,
    // the first example's result at `?w=256`; a model with none keeps its kind's icon on the square
    thumb:
      row.thumb === undefined || ctx.offline === true
        ? undefined
        : hubImageUrl(row.thumb, { w: 256 }),
    thumbIcon: KIND_ICONS[row.kind],
    provider: row.provider,
  };
  VIEWS.set(row, { key, card });
  return card;
}

/** The tags of a row's page: the list card's, and the architecture the file names (the list leaves it out). */
export const helperPageFacts = (row: HelperRow): CatalogFact[] => [
  ...factsOf(row),
  ...(row.architecture === undefined
    ? []
    : [
        {
          icon: 'architecture',
          text: row.architecture,
          hint: w().web.entities.llm.row.architecture(row.architecture),
          slot: 6,
        } as const,
      ]),
];

/** The facts of a page: the author, and the licence as the licence row at the page's end says it (the card carries the rest). */
export const helperFacts = (row: HelperRow): DetailFacts => ({
  parts: row.author === undefined ? [] : [row.author],
  marks: 0,
  license: licenseOf(row),
});

/** The status line of the list: «64 моделі | оновлено о 14:20» while the sources are fresh, else why not. */
export const helperFetchFact = modelsFetchFact;
