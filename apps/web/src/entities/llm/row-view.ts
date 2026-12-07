import { language, w } from '../../shared/i18n/index.ts';
import {
  compactCount,
  fitCard,
  fitHint,
  formatFileSize,
  licenseCells,
  licenseOf,
  ownerPictureUrl,
  releaseFact,
} from '../../shared/lib/index.ts';
import { crownMark } from '../../shared/ui/index.ts';
import { repoSlot, rowSize } from './file-state.ts';
import { runMarks } from './hub-view.ts';
import { contextWord, optionWord } from './size.ts';

import type { ListSlotContext } from './file-state.ts';

import type { FitReading } from '../../shared/lib/index.ts';
import type { CatalogFact, CatalogRow, CatalogStats, HeadMark } from '../../shared/ui/index.ts';
import type { LlmHubRepo, LlmInstalled } from '@onart/contracts';

/** What the card draws of a repo beside its action: the objects stay the same while the repo does, so a page appended draws no card again. */
export interface LlmRowView {
  stats: CatalogStats;
  /** The icons after the name: the crown, how the model runs here or why it does not. */
  marks: readonly HeadMark[];
  facts: readonly CatalogFact[];
  /** The 256 px picture of the repo's owner (Hugging Face): a GGUF repo carries none of its own. */
  ownerThumb: string | undefined;
}

const VIEWS = new WeakMap<LlmHubRepo, { key: string; view: LlmRowView }>();

/** The figure of a count for the card's first line; a zero leaves its slot empty. */
const figure = (count: number): string | null => (count > 0 ? compactCount(count) : null);

/**
 * The tags of a repo's second line, each an icon and its word, in this order: the size label, the author (the author's own icon, solid in a circle when the studio trusts them), the context, the licence, the release date (the repo's
 * creation), how many quants it has and «зір»; a missing one leaves its column empty.
 */
function factsOf(repo: LlmHubRepo): CatalogFact[] {
  const release = releaseFact(repo.createdAt);
  const quants = repo.quantCount ?? 0;
  return [
    ...(repo.params === undefined
      ? []
      : [
          {
            icon: 'params',
            text: repo.params,
            hint: w().web.entities.llm.row.params(repo.params),
            slot: 1,
          } as const,
        ]),
    repo.trusted
      ? {
          icon: 'author-verified',
          text: repo.author,
          hint: `${w().web.shared.lib.hubWords.verifiedAuthor}: ${repo.author}`,
          slot: 2,
        }
      : {
          icon: 'author',
          text: repo.author,
          hint: w().web.entities.llm.row.author(repo.author),
          slot: 2,
        },
    ...(repo.contextMax === undefined || repo.contextMax <= 0
      ? []
      : [
          {
            icon: 'context',
            text: contextWord(repo.contextMax),
            hint: w().web.entities.llm.row.contextHint(contextWord(repo.contextMax)),
            slot: 3,
          } as const,
        ]),
    ...licenseCells(licenseOf(repo.license, repo.licenseClass), 4),
    ...(release === undefined
      ? []
      : [{ icon: 'released', text: release.text, hint: release.hint, slot: 5 } as const]),
    ...(quants < 2
      ? []
      : [
          {
            icon: 'stacks',
            text: String(quants),
            hint: w().web.entities.llm.row.quants(String(quants)),
            slot: 6,
          } as const,
        ]),
    ...(repo.vision === true
      ? [
          {
            icon: 'preview',
            text: w().web.entities.llm.hub.vision,
            hint: w().web.entities.llm.row.seesImages,
            slot: 7,
          } as const,
        ]
      : []),
  ];
}

/**
 * The words of a repo's card: the likes and downloads of the first line, its marks (the crown, how the model runs here) and the tags of the second. Remembered by the
 * repo object, so a refetch that kept a row gives its card the same objects.
 */
export function llmRowView(repo: LlmHubRepo, reading: FitReading): LlmRowView {
  const key = `${language.value}/${String(reading.gpuTotalMb)}/${String(reading.ramMb)}`;
  const known = VIEWS.get(repo);
  if (known?.key === key) {
    return known.view;
  }
  const view: LlmRowView = {
    stats: { likes: figure(repo.likes), downloads: figure(repo.downloads) },
    marks: [
      ...crownMark(repo.curated !== undefined),
      ...runMarks({
        fit: repo.fit,
        fitHint: fitHint(repo.fit),
        fitCard: fitCard(repo.fit, {
          needMb: (repo.recommended ?? repo.smallest)?.needMb,
          ...reading,
        }),
        needsNewerEngine: repo.needsNewerEngine,
        notAssistant: repo.notAssistant,
      }),
    ],
    facts: factsOf(repo),
    ownerThumb: ownerPictureUrl(repo.repo, { w: 256 }),
  };
  VIEWS.set(repo, { key, view });
  return view;
}

/** A repo as a card of the list (`c-catalog-rows`' `CatalogRow`): its words, its trailing slot and size, and the file the slot acts on. */
export interface LlmCard extends CatalogRow {
  /** The recommended quant the slot downloads or cancels; none for a repo without one (the page offers every quant). */
  file: string | undefined;
  /** A download of the repo is queued or on its way (`SlotView.running`). */
  running: boolean;
  /** The installed ids the hub names as the repo's quants (`LlmHubRepo.here`); empty while its detail is unread. */
  here: readonly string[];
}

const NO_FILES: readonly string[] = [];

/** The file format's suffix of a repo name («Qwen3.5-4B-GGUF»): a technical word the page says, never the list. */
const FORMAT_SUFFIX = /[-_ ]GGUF$/i;

/** The name a list shows: the repo's, without its file format. */
const listName = (name: string): string => name.replace(FORMAT_SUFFIX, '');

/** The button's name: «Встановити Q6_K · 6,6GB» (the quant it fetches and its size) while it installs the recommended quant; the slot's own while it does anything else. */
function buttonLabel(repo: LlmHubRepo, slotLabel: string, installs: boolean): string {
  const size = rowSize(repo);
  return installs && repo.recommended !== undefined && size !== ''
    ? `${w().common.install} ${repo.recommended.label} · ${size}`
    : slotLabel;
}

/**
 * A row of the list as a card for the slot `ctx` (the session's failures, the device); a card says nothing of the helper. A row of a file of his own (`local`) is the card of that model,
 * the white check and no download.
 */
export function llmCard(repo: LlmHubRepo, ctx: ListSlotContext, reading: FitReading): LlmCard {
  if (repo.local !== undefined) {
    return { ...modelCard(repo.local, reading), file: undefined, running: false, here: NO_FILES };
  }
  const slot = repoSlot(repo, ctx);
  return {
    id: repo.repo,
    name: listName(repo.name),
    title: repo.repo,
    ...llmRowView(repo, reading),
    provider: repo.provider,
    thumb: undefined,
    word: slot.word,
    hint: slot.title,
    size: rowSize(repo),
    action: slot.action,
    label: buttonLabel(repo, slot.label, slot.action === 'download' && slot.word === null),
    refused: slot.refused,
    ...(slot.locked === true ? { locked: true as const } : {}),
    running: slot.running,
    file: repo.recommended?.path,
    here: repo.here ?? NO_FILES,
  };
}

/**
 * The tags of a model the hub does not list: the architecture its header names, the context it allows, its quant and «зір», in the columns of the repos' (a missing one leaves its column empty); «змінено» when a parameter
 * departs from the recommended.
 */
function modelFacts(model: LlmInstalled): CatalogFact[] {
  return [
    ...(model.architecture === undefined
      ? []
      : [
          {
            icon: 'architecture',
            text: model.architecture,
            hint: w().web.entities.llm.row.architecture(model.architecture),
            slot: 2,
          } as const,
        ]),
    ...(model.contextMax === undefined || model.contextMax <= 0
      ? []
      : [
          {
            icon: 'context',
            text: contextWord(model.contextMax),
            hint: w().web.entities.llm.row.contextHint(contextWord(model.contextMax)),
            slot: 3,
          } as const,
        ]),
    ...(model.quant === ''
      ? []
      : [
          {
            icon: 'words',
            text: model.quant,
            hint: w().web.entities.llm.row.quant(model.quant),
            slot: 4,
          } as const,
        ]),
    ...(model.vision
      ? [
          {
            icon: 'preview',
            text: w().web.entities.llm.hub.vision,
            hint: w().web.entities.llm.row.seesImages,
            slot: 5,
          } as const,
        ]
      : []),
    ...(Object.keys(model.overrides).length > 0
      ? [
          {
            icon: 'tune',
            text: w().web.entities.llm.installed.changed,
            hint: w().web.entities.llm.row.paramsChanged(optionWord(model.effective.context)),
            slot: 6,
          } as const,
        ]
      : []),
  ];
}

/** The marks of a model the hub does not list: a damaged file (its header is unreadable), else how it runs here. */
const modelMarks = (model: LlmInstalled, reading: FitReading | undefined): HeadMark[] =>
  model.broken === true
    ? [{ icon: 'unread', label: w().web.entities.llm.row.unreadable, tone: 'warn' }]
    : runMarks({
        fit: model.fit,
        fitHint: fitHint(model.fit),
        fitCard:
          reading === undefined
            ? undefined
            : fitCard(model.fit, { needMb: model.needMb, ...reading }),
        needsNewerEngine: model.needsNewerEngine,
        notAssistant: model.notAssistant,
      });

/**
 * The card of a model the hub does not list (a file placed by hand): its architecture, context and quant as tags, its marks, the size, the white check; its menu is the row's. With the `reading` the list's answer carries, the fit mark's hover is the card of two bars;
 * without one (the installed answer has none) it says the words.
 */
export function modelCard(model: LlmInstalled, reading?: FitReading): CatalogRow {
  return {
    id: model.id,
    name: model.name,
    title: model.id,
    provider: 'local',
    stats: {},
    marks: modelMarks(model, reading),
    facts: modelFacts(model),
    thumb: undefined,
    word: null,
    hint: undefined,
    size: formatFileSize(model.bytes + (model.projector?.bytes ?? 0)),
    action: 'installed',
    label: w().common.installed,
    menu: true,
  };
}
