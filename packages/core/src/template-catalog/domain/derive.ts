import { createHash } from 'node:crypto';

import { parseTemplateUrl } from './files.ts';

import type { BoundFile } from './bind.ts';
import type { RepoView } from './files.ts';
import type { IndexEntry } from './index-entry.ts';
import type { Review, ReviewLicense } from './review.ts';
import type { Proposal } from './bind.ts';

// What `review.json` held, read from its sources instead: the index, the template's own values and the Hugging Face
// card. The overlay (the `overlay` a build is given) is laid over the result by the caller.

/** The name a manifest carries for a licence nobody has read (a row shows none). */
export const UNKNOWN_LICENSE = 'unknown';

/** Licence ids that allow commercial use without a condition the studio would have to show. */
const COMMERCIAL = [
  'apache-2.0',
  'mit',
  'bsd-2-clause',
  'bsd-3-clause',
  'cc0-1.0',
  'unlicense',
  'cc-by-4.0',
];

/** The rank of the first model built from the index: the shipped models keep theirs, below this. */
const DERIVED_RANK_BASE = 200;

/** The licence from the card's Hugging Face tags (`license:<id>`), or the card's own `license` field; unclear is `unknown`, never commercial. */
export function licenseOf(view: RepoView | undefined): ReviewLicense {
  const tagged = view?.tags?.find((tag) => tag.startsWith('license:'))?.slice('license:'.length);
  const id = view?.license ?? tagged;
  if (id === undefined || id === '' || id === 'other') {
    return { name: UNKNOWN_LICENSE, commercial: 'unknown' };
  }
  const commercial = COMMERCIAL.includes(id) ? 'yes' : /-nc\b|-nc-/.test(id) ? 'no' : 'unknown';
  return { name: id, commercial };
}

/** The longest model id. */
const MAX_ID = 64;

/** Names Windows keeps for devices: an id is a folder of the entry store. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

/** A short stable hash of a template's name, for an id its name alone cannot make. */
export const nameHash = (name: string): string =>
  createHash('sha256').update(name).digest('hex').slice(0, 8);

/**
 * An id and a short name for a template that no overlay row names: the template's name, lower-cased with dashes. A name that makes no
 * valid id (empty, too long, a name Windows keeps for a device) is kept apart by its hash.
 */
export function idOf(name: string): string {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (id === '' || WINDOWS_RESERVED.test(id)) {
    return `${id === '' ? 'template' : id}-${nameHash(name)}`;
  }
  if (id.length > MAX_ID) {
    return `${id.slice(0, MAX_ID - 9).replace(/-+$/, '')}-${nameHash(name)}`;
  }
  return id;
}

/** The title of a template without the «: Text to Image» tail the index adds. */
const labelOf = (row: IndexEntry): string =>
  (row.title ?? row.name).replace(/\s*[:\-–]\s*text[- ]to[- ]image\s*$/i, '').trim();

/** The repo that stands for a template's model: the first file's repo that is not a ComfyUI repack, else the first file's. */
export function cardOf(files: readonly BoundFile[]): string | undefined {
  const repos = files.flatMap((file) => {
    try {
      return [parseTemplateUrl(file.url).repo];
    } catch {
      // A file off Hugging Face is refused when its files are planned; here it only has no card.
      return [];
    }
  });
  return repos.find((repo) => !repo.startsWith('Comfy-Org/')) ?? repos[0];
}

/** What the review of a template is derived from. */
export interface ReviewSource {
  readonly row: IndexEntry;
  /** The Hugging Face repo that stands for the model. */
  readonly card: string;
  /** The card as Hugging Face answered, or `undefined` when it did not (the licence stays unknown). */
  readonly view: RepoView | undefined;
  readonly proposal: Proposal;
  /** The template's place by the index's popularity, most used first. */
  readonly place: number;
}

/** The widest side a derived entry offers, pending a limit the model's own card gives. */
const MAX_SIDE = 2048;
const MIN_SIDE = 256;

/** The limits of a derived entry: the latent node's grid, with the sides rounded onto it. */
function limitsOf(grid: number): Review['limits'] {
  const onGrid = (side: number): number => Math.ceil(side / grid) * grid;
  return {
    minSide: onGrid(MIN_SIDE),
    maxSide: Math.floor(MAX_SIDE / grid) * grid,
    multipleOf: grid,
  };
}

/**
 * The review of a template with no overlay row: label and date from the index, maker and licence from the card's repo, the limits
 * wide, the ranges around the template's own steps and cfg. `rank` is the template's place by the index's popularity.
 */
export function reviewOf(source: ReviewSource): Review {
  const { row, card, view, proposal, place } = source;
  const id = idOf(row.name);
  const cfg = proposal.cfg ?? 1;
  return {
    id,
    label: labelOf(row),
    short: id.replace(/-/g, '').slice(0, 12) || 'model',
    template: row.name,
    maker: card.split('/')[0] ?? card,
    card,
    rank: DERIVED_RANK_BASE + place,
    ...(row.date === undefined ? {} : { date: row.date }),
    license: licenseOf(view),
    defaultsSource: 'template',
    limits: limitsOf(proposal.grid),
    advanced: {
      steps: [1, Math.max(60, proposal.steps * 2)],
      cfg: [0, Math.max(10, Math.ceil(cfg * 2)), 0.1],
    },
  };
}
