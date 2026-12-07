import { fitTier } from '@onart/contracts';

import {
  isNsfw,
  licenseClassField,
  licenseLinkOf,
  repoTitle,
  timestampOf,
} from '../../hub/index.ts';
import { fitOfFile } from './hub-verdict.ts';

import type { HubFileVerdict, HubRepoView } from './hub-verdict.ts';
import type { MemoryBudget } from './catalog-row.ts';
import type { HubRepoRaw } from '../../hub/index.ts';
import type {
  DiffusionEntry,
  DiffusionHub,
  DiffusionHubFile,
  SourceKeyName,
} from '@onart/contracts';

// The row and the page's file lines of a Hugging Face repo: what the catalog shows of it. Pure.

/** The rank of the first Hugging Face row: after the index's models and the user's own files, before the templates that did not build. */
const HUB_RANK_BASE = 70_000;

/** `{ [key]: value }`, or nothing when the value is absent: an object that must not carry an `undefined`. */
const given = <K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> =>
  value === undefined ? {} : ({ [key]: value } as Record<K, V>);

/** What a row needs of a repo besides its view. */
export interface HubRowInput {
  readonly repo: HubRepoRaw;
  /** The model id (`hubModelId`). */
  readonly id: string;
  /** Where the repo stands in the list's order (most downloaded first). */
  readonly place: number;
  readonly view: HubRepoView;
  readonly budget: MemoryBudget;
  /** The names of the entries the verdict points at, by entry id. */
  readonly labels: (ids: readonly string[]) => Record<string, string> | undefined;
  /** The token a gated repo asks and the user has not stored (the row's download stands locked for it). */
  readonly needsKey?: SourceKeyName | undefined;
}

/** The licence of a repo as a row says it: the code the card gives, its class and its page. */
function licenseOfRepo(
  repo: Pick<HubRepoRaw, 'license' | 'licenseLink'>,
): DiffusionEntry['license'] {
  return {
    ...given('name', repo.license),
    commercial: licenseClassField(repo.license).licenseClass ?? 'unknown',
    ...given('url', licenseLinkOf(repo.licenseLink).licenseLink),
  };
}

/** The verdict fields of the `hub` block: the family the file runs on and how it was read, from the judgement of the repo's main file. */
function verdictOf(
  view: HubRepoView,
  labels: HubRowInput['labels'],
): Pick<DiffusionHub, 'familyFrom' | 'candidates' | 'family' | 'similar' | 'labels' | 'refusal'> {
  const judgement = view.main?.judgement;
  const ids = [judgement?.family, judgement?.similar, ...(judgement?.candidates ?? [])];
  const named = labels(ids.filter((one): one is string => one !== undefined));
  return {
    ...given('familyFrom', judgement?.familyFrom),
    ...given('candidates', judgement === undefined ? undefined : [...judgement.candidates]),
    ...given('family', judgement?.family),
    ...given('similar', judgement?.similar),
    ...given('labels', named),
    ...given('refusal', view.refusal ?? view.main?.refusal),
  };
}

/** The `hub` block of a repo's row. */
function hubBlock(input: HubRowInput): DiffusionHub {
  const { repo, view, needsKey } = input;
  return {
    repo: repo.id,
    ...given('revision', repo.sha),
    state: needsKey === undefined ? view.state : 'gated',
    runnable: view.runnable,
    likes: repo.likes,
    downloads: repo.downloads,
    ...given('file', view.main?.file.path),
    ...given('folder', view.main?.folder),
    ...verdictOf(view, input.labels),
    ...(isNsfw(repo.tags) ? { adult: true as const } : {}),
    ...given('needsKey', needsKey),
    ...(needsKey === undefined ? {} : { keyLocked: true as const }),
  };
}

/** The reason a repo's row carries, as text and as a code: why it cannot run, or why its family is not settled. */
const reasonOf = (view: HubRepoView): Pick<DiffusionEntry, 'unbuilt' | 'cause'> => {
  const source = view.state === 'refused' ? view : view.state === 'choose' ? view.main : undefined;
  return {
    ...given('unbuilt', source?.reason),
    ...given('cause', source?.cause),
  };
};

/** The size a row says: the whole set of the file that runs (its parts included), else the file the repo stands for, else its biggest. */
const sizeOf = (view: HubRepoView): number =>
  (view.state === 'runs' ? view.main?.setBytes : undefined) ??
  view.main?.file.bytes ??
  view.files[0]?.file.bytes ??
  0;

/** How the file that runs fits this PC: the one judgement of the studio over the memory its whole set needs. */
const fitOf = (main: HubFileVerdict | undefined, budget: MemoryBudget): DiffusionEntry['fit'] =>
  fitTier({ needMb: main?.needMb, gpuTotalMb: budget.gpuTotalMb, ramTotalMb: budget.ramTotalMb });

/**
 * The row of a Hugging Face repo (`source` `hub`, `provider` `huggingface`): its name and owner, the licence its card names, the modes of the
 * family its file runs on, the size and the memory of that file's whole set (its parts included) and the fit of that set to this PC. Nothing is
 * installed (`installed` `none`: `missingBytes` is the whole set); a repo that cannot run, or whose family is to be chosen, has its reason in
 * `unbuilt`, as a file of his own does. The release date is the repo's creation, so «Нові» lists the newest repos first.
 */
export function hubRow(input: HubRowInput): DiffusionEntry {
  const { repo, view, budget } = input;
  const main = view.state === 'runs' ? view.main : undefined;
  const bytes = sizeOf(view);
  return {
    id: input.id,
    label: repoTitle(repo),
    maker: repo.author,
    modes: Object.keys(main?.judgement?.entry?.manifest.modes ?? {}),
    license: licenseOfRepo(repo),
    bytes,
    missingBytes: bytes,
    fit: fitOf(main, budget),
    ...given('needMb', main?.needMb),
    installed: 'none',
    source: 'hub',
    provider: 'huggingface',
    rank: HUB_RANK_BASE + input.place,
    ...given('date', timestampOf(repo.createdAt) ?? timestampOf(repo.lastModified)),
    card: repo.id,
    ...reasonOf(view),
    hub: hubBlock(input),
  };
}

/** One file of the repo as its page lists it: how the studio reads it, why not when it does not, and how a file that runs fits this PC. */
export function hubFileLine(
  file: HubFileVerdict,
  chosen: HubFileVerdict | undefined,
  budget: MemoryBudget,
): DiffusionHubFile {
  return {
    path: file.file.path,
    bytes: file.file.bytes,
    state: file.state,
    ...given('reason', file.reason),
    ...given('cause', file.cause),
    ...given('refusal', file.refusal),
    ...given('family', file.judgement?.family),
    ...(chosen?.file.path === file.file.path ? { chosen: true as const } : {}),
    ...given('fit', fitOfFile(file, budget)),
    ...given('needMb', file.needMb),
  };
}
