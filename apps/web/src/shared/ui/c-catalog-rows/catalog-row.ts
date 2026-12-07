import { w } from '../../i18n/index.ts';
import { fitWords } from '../../lib/index.ts';

import type { CatalogFact, CatalogStats, HeadMark } from '../c-catalog-card/catalog-card-types.ts';
import type { IconName } from '../icons/registry.ts';
import type { FitCard } from '../../lib/index.ts';
import type { FitTier, Provider } from '@onart/contracts';

/** One card of `c-catalog-rows`, already decided by the widget: what the card says and which slot state it is in. */
export interface CatalogRow {
  /** The row's key and what `open` / `download` / `cancel` say. */
  id: string;
  name: string;
  /** The name's hover (the full id). */
  title: string;
  stats?: CatalogStats | undefined;
  /** The marks beside the name, each an icon with its tooltip: the crown, how the model runs here, its reasons, 18+ (`crownMark`, `fitMark`). */
  marks: readonly HeadMark[];
  /** Where the row's list comes from: the card's logo at the start of its name row. */
  provider?: Provider | undefined;
  /** The second line: every fact an icon and its word, in the row's order. */
  facts: readonly CatalogFact[];
  /** The running word («у черзі», «42%», «не вдалося») in the button's label, or null, and its hover. */
  word: string | null;
  hint: string | undefined;
  /** The button's label while no word runs: the size. */
  size: string;
  /** The trailing button, and its accessible name. */
  action: 'download' | 'cancel' | 'installed' | null;
  label: string;
  /** Why the button is refused on this device (the right «Моделі» is off on the PC): it stays, dimmed, with this tooltip. */
  refused?: string | undefined;
  /** The button wears a lock: the download needs a key that is not stored (`refused` names it). */
  locked?: true | undefined;
  /** The 256 px picture's URL, or undefined for the placeholder. */
  thumb: string | undefined;
  /** The 256 px picture of the entry's author on Hugging Face, shown when `thumb` is none or fails; none for an entry with no author there. */
  ownerThumb?: string | undefined;
  /** The placeholder of a card that is not a model of the catalog («Інший сервер»: `server`); the catalog's own `thumbIcon` when absent. */
  thumbIcon?: IconName | undefined;
  /** The file the slot downloads or cancels (a catalog whose card acts on one file); the pane says it with `download` and `cancel`. */
  file?: string | undefined;
  /** The card has a context menu of the widget's (the installed model's «Видалити»); the card then says `menu`. */
  menu?: boolean | undefined;
  /** The word of the section the row belongs to (a kind of the catalog): `c-catalog-rows` draws a head over the first row of each run of rows that share it; absent, no heads. */
  section?: string | undefined;
  /** The card opens nothing and carries no install (a template the studio cannot build yet): the pane never says `open` for it. */
  closed?: boolean | undefined;
}

/**
 * A list's card as the model's page draws it: the same words, with the button and the running word gone, as the status row under the card says what the button did and
 * the size.
 */
export function pageRow<
  Row extends Pick<
    CatalogRow,
    'word' | 'hint' | 'size' | 'action' | 'label' | 'refused' | 'locked'
  >,
>(row: Row): Row {
  return {
    ...row,
    word: null,
    hint: undefined,
    action: null,
    label: '',
    refused: undefined,
    locked: undefined,
    size: '',
  };
}

/** The crown of a model the studio advises: white, by the name; none for a model it does not. */
export const crownMark = (on: boolean): HeadMark[] =>
  on
    ? [{ icon: 'recommended-file-filled', label: w().web.shared.lib.hubWords.recommendedModel }]
    : [];

/** The tone of each tier of a fit. */
const FIT_TONES = { full: 'ok', partial: 'warn', none: 'bad' } as const;

/** The first letter small, so a tier's word and its numbers read as one tooltip («Швидко: влазить у VRAM»). */
const lower = (text: string): string => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

/**
 * How the model runs on this PC as the one coloured icon by its name: «Швидко» green, «Повільно» orange, «Не потягне» red; its tooltip says the word, then what the
 * judgement found (`hint`: «Влазить у VRAM»); with the figures of `fitCard` (`card`) the hover is the card of two bars instead of the words. Nothing for a tier that is not known.
 */
export function fitMark(tier: FitTier, hint: string | undefined, card?: FitCard): HeadMark[] {
  if (tier === 'unknown') {
    return [];
  }
  const word = fitWords(tier, hint).fitWord ?? '';
  return [
    {
      icon: 'fit',
      label: hint === undefined ? word : `${word}: ${lower(hint)}`,
      tone: FIT_TONES[tier],
      ...(card === undefined ? {} : { fit: card }),
    },
  ];
}

/** The icons of the facts a model's page says again below its head: the licence (its last row), vision («Зір»), hearing and the count of quants or files (their groups). */
const SAID_BELOW: ReadonlySet<IconName> = new Set(['license', 'preview', 'hearing', 'stacks']);

/**
 * The props of `c-catalog-card` `still` for a row on a model's page: the card's two lines as the page's head says them, minus what the page says below (the licence, vision,
 * hearing, the count of quants or files) and without the size (the status row says it).
 */
export const stillCard = (
  row: Pick<
    CatalogRow,
    'id' | 'name' | 'title' | 'stats' | 'marks' | 'facts' | 'thumb' | 'ownerThumb'
  >,
) => ({
  id: row.id,
  name: row.name,
  title: row.title,
  stats: row.stats,
  marks: row.marks,
  facts: row.facts.filter((fact) => !SAID_BELOW.has(fact.icon)),
  thumb: row.thumb,
  ownerThumb: row.ownerThumb,
});
