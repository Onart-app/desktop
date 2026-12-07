import { language, w } from '../../shared/i18n/index.ts';
import {
  compactCount,
  filesHere,
  hubImageUrl,
  licenseCells,
  licenseOf,
  ownerPictureUrl,
  releaseFact,
} from '../../shared/lib/index.ts';
import { repoSlot, rowSize } from './file-state.ts';

import type { SlotContext } from '../../shared/lib/index.ts';
import type { CatalogFact, CatalogRow, CatalogStats, HeadMark } from '../../shared/ui/index.ts';
import type { HubRepo } from '@onart/contracts';

/** What the card draws of a repo beside its action: the objects stay the same while the repo does, so a page appended draws no card again. */
export interface LoraRowView {
  stats: CatalogStats;
  /** The icons after the name: 18+ for a community-marked nsfw LoRA, and for a file of his own whose header was not read. */
  marks: readonly HeadMark[];
  facts: readonly CatalogFact[];
  /** The 256 px picture's URL, or undefined for the placeholder. */
  thumb: string | undefined;
  /** The 256 px picture of the repo's owner (Hugging Face), shown when the repo has none of its own; undefined for a file of the user's own. */
  ownerThumb: string | undefined;
}

const VIEWS = new WeakMap<HubRepo, { lang: string; view: LoraRowView }>();

/** The figure of a count for the card's first line; a zero leaves its slot empty. */
const figure = (count: number): string | null => (count > 0 ? compactCount(count) : null);

/** The base model as a fact of a card: a file the hub does not know has this alone (the base its header names; no licence, no release date), a Civitai repo has it first. */
function localFactsOf(base: string | undefined): CatalogFact[] {
  return base === undefined
    ? []
    : [{ icon: 'lora', text: base, hint: w().web.entities.lora.row.base(base), slot: 1 }];
}

/**
 * The tags of a repo, each an icon and its word, in this order: the base model a Civitai repo names, the author, the licence, the release date (the repo's creation), «правка» for an image-to-image LoRA and how many files the repo has (when
 * several); a missing licence or date leaves its column empty.
 */
function factsOf(repo: HubRepo): CatalogFact[] {
  if (repo.local !== undefined) {
    return localFactsOf(repo.local.base);
  }
  const own = ownFactsOf(repo);
  // a Civitai repo names its base model: the fact a file of his own shows, in its place (the first), the rest one place on
  return repo.base === undefined
    ? own
    : [...localFactsOf(repo.base), ...own.map((fact) => ({ ...fact, slot: fact.slot + 1 }))];
}

/** The tags a repo of the hub has of its own: author, licence, release date, «правка» and the files. */
function ownFactsOf(repo: HubRepo): CatalogFact[] {
  const release = releaseFact(repo.createdAt);
  return [
    {
      icon: 'author',
      text: repo.author,
      hint: w().web.entities.llm.row.author(repo.author),
      slot: 1,
    },
    ...licenseCells(licenseOf(repo.license, repo.licenseClass), 2),
    ...(release === undefined
      ? []
      : [{ icon: 'released', text: release.text, hint: release.hint, slot: 3 } as const]),
    ...(repo.kind === 'edit'
      ? [
          {
            icon: 'edit',
            text: w().web.shared.lib.hubWords.editTag,
            hint: w().web.entities.lora.row.forEditing,
            slot: 4,
          } as const,
        ]
      : []),
    ...(repo.fileCount > 1
      ? [
          {
            icon: 'stacks',
            text: String(repo.fileCount),
            hint: w().web.entities.lora.row.files(String(repo.fileCount)),
            slot: 5,
          } as const,
        ]
      : []),
  ];
}

/** The marks of a repo: 18+ for a community-marked nsfw one; for a file of his own whose header the studio could not place, that its fit to the model is not known. */
function marksOf(repo: HubRepo): HeadMark[] {
  if (repo.local !== undefined) {
    return repo.local.compatibility === 'unknown'
      ? [
          {
            icon: 'unread',
            label: w().web.entities.lora.row.unreadable,
            tone: 'warn',
          },
        ]
      : [];
  }
  return repo.nsfw ? [{ icon: 'adults', label: '18+', tone: 'bad' }] : [];
}

/**
 * The words of a repo's card: the likes and downloads of the first line, its marks and the tags of the second. Remembered by the repo
 * object, so a refetch that kept a row gives its card the same objects.
 */
export function loraRowView(repo: HubRepo): LoraRowView {
  const known = VIEWS.get(repo);
  if (known?.lang === language.value) {
    return known.view;
  }
  const view: LoraRowView = {
    stats: { likes: figure(repo.likes), downloads: figure(repo.downloads) },
    marks: marksOf(repo),
    facts: factsOf(repo),
    thumb: repo.thumb === undefined ? undefined : hubImageUrl(repo.thumb, { w: 256 }),
    // the owner's avatar is Hugging Face's: a Civitai repo's owner `civitai` is the studio's namespace, not a person
    ownerThumb:
      repo.local === undefined && repo.provider === 'huggingface'
        ? ownerPictureUrl(repo.repo, { w: 256 })
        : undefined,
  };
  VIEWS.set(repo, { lang: language.value, view });
  return view;
}

/** A repo as a card of the list (`c-catalog-rows`' `CatalogRow`): its words, its trailing slot and size, and the file the slot acts on. */
export interface LoraCard extends CatalogRow {
  /** The file the slot downloads or cancels; none for a repo of several (the page holds them). */
  file: string | undefined;
  /** A download of the repo is queued or on its way (`SlotView.running`). */
  running: boolean;
  /** The repo itself when it is a file of the user's own the hub does not know: its page is made from it, not from a hub detail. */
  local: HubRepo | undefined;
  /** The catalog names of the repo's files that are on this PC (what `loras.delete` takes); none while the studio has not read the repo. */
  here: readonly string[];
}

/** A repo as a card of the list for the slot `ctx` (the session's failures, the device). */
export function loraCard(repo: HubRepo, ctx: SlotContext): LoraCard {
  const slot = repoSlot(repo, ctx);
  return {
    id: repo.repo,
    name: repo.name,
    title: repo.local?.name ?? repo.repo,
    ...loraRowView(repo),
    provider: repo.provider,
    word: slot.word,
    hint: slot.title,
    size: rowSize(repo),
    action: slot.action,
    label: slot.label,
    refused: slot.refused,
    ...(slot.locked === true ? { locked: true as const } : {}),
    running: slot.running,
    file: repo.files?.length === 1 ? repo.files[0]?.path : undefined,
    local: repo.local === undefined ? undefined : repo,
    here: [...filesHere(repo.files ?? []).values()],
  };
}
