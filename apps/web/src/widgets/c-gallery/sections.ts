import { w } from '../../shared/i18n/index.ts';
import {
  authorLabel,
  canHoldTransparency,
  hasParams,
  isGenerateItem,
  isImportItem,
  longSideLabel,
  placed,
  revivableName,
  trashSource,
  whiteFactOf,
  workOf,
} from '../../entities/frame/index.ts';
import { cardIdOf, DEFAULT_PROFILE_NAME, passesVote } from '@onart/contracts';

import { splitCardJobs } from './making-cards.ts';
import { pendingOf, turnLookups } from './turn-lookups.ts';

import type { TurnLookups } from './turn-lookups.ts';
import type { PendingEntry, WhiteFact } from '../../entities/frame/index.ts';
import type {
  CardId,
  Frame,
  FrameId,
  ImportListItem,
  ImportSummary,
  Job,
  JobId,
  ModelId,
  NoteSummary,
  ProjectId,
  QueueTurnProgress,
  TurnFrameSummary,
  TurnId,
  TurnListEntry,
  TurnListItem,
  TurnSummary,
  Vote,
  VoteFilter,
} from '@onart/contracts';

export type { PendingEntry } from '../../entities/frame/index.ts';

/** The mark a tile carries when a procedure made its frame: the size it ended at, and for a cutout the `transparent` icon before it. */
export interface FrameBadge {
  /** A cutout: the tile draws the `transparent` icon, then `size`, the long side (`longSideLabel`: «2K», «1536»); null where none is known. */
  cutout: boolean;
  size: string | null;
}

/** The badge for a frame's `mode`: a procedure names itself by the long side it ended at («2K» in whole 1024s, else digits), a generation mode has none. */
export function badgeOfMode(
  mode: string,
  size?: { width: number; height: number },
): FrameBadge | null {
  if (mode === 'upscale-2048' || mode === 'upscale') {
    const ended = mode === 'upscale' ? size : { width: 2048, height: 2048 };
    return ended === undefined ? null : { cutout: false, size: longSideLabel(ended) };
  }
  if (mode !== 'cutout') {
    return null;
  }
  return { cutout: true, size: size === undefined ? null : longSideLabel(size) };
}

/** The words of the versions' count for a screen reader: the tile draws only the icon and the number. */
export const versionsLabel = (versions: number): string =>
  w().web.widgets.cGallery.tile.versions(versions);

/** A finished frame in the gallery. */
export interface FrameEntry {
  kind: 'frame';
  /** Unique in the flow (the same frame may sit in two groups). */
  key: string;
  id: FrameId;
  /**
   * The project the frame is in, when the list says so (the plain gallery, «Обране», «Кошик»); absent in a group of the
   * grouped gallery, which only exists inside the project on screen. «Перемістити…» and «Відновити» read it.
   */
  projectId?: ProjectId;
  /** In «Кошик», a frame whose project was deleted: «з видаленої колекції <name>» (`trashSource`); absent otherwise. */
  trashSource?: string;
  /** With `trashSource`: the project is in the trash and can come back whole (its name, `revivableName`): the restore dialog's first row. */
  revivable?: string;
  width: number;
  height: number;
  /** When the frame was made: the plain gallery's day headings read it (`dayRuns`); absent in a group, whose request has the time. */
  at?: string;
  /** The user's vote on the frame: its mark (a liked tile shows the like, a disliked one the dislike); absent: none. */
  vote?: Vote | undefined;
  /** The frame is in «Обране»: its filled star, apart from the vote. */
  favorite?: boolean;
  /** The user's comment on the frame (the bubble on its tile, the text its tooltip); null when it has none. */
  comment: string | null;
  /** An agent made the frame and the tile is in the plain gallery: it carries the terminal mark (a group's head says it for its tiles). */
  agent: boolean;
  /** The tooltip of the terminal mark («Claude · CLI», with the author's slug when it is not `claude`); empty without the mark. */
  agentHint: string;
  /** The picture is the user's own (an imported frame or a child of one): no «Промт у поле» on its tile. */
  imported: boolean;
  /** The tile is in the plain gallery and the picture came in through an upload: it carries the «Завантажено» mark (a group's head says it for its tiles). */
  uploaded: boolean;
  /** The card the tile stands for: where a job that makes a new version of it is drawn (`Job.cardId`, `work`). */
  cardId: CardId;
  /** How many versions the card has in the tile's status (1: none to show, the badge's `versions` part). */
  versions: number;
  /** The job that made the frame, when the list says so: its last live picture stays on the tile until the frame's own has loaded (`live-handover.ts`). */
  jobId?: JobId;
  /**
   * The work on the card's next version (a job with its `cardId`): the live preview, the step and the × draw on
   * this tile (`c-gallery-work`) instead of a pending tile of their own. Set by `buildSections` on the tile of the card; absent
   * when nothing runs for it.
   */
  work?: PendingEntry;
  /** Set on a 2048 or a cut-out child, so it does not look like its parent; the grouped gallery lists generation frames only. */
  badge: FrameBadge | null;
  /** The model that drew the frame; null for the user's own picture, which has no «Розмір» tag. */
  model: ModelId | null;
  /** The frame carries a request (`hasParams`): not an imported picture (a procedure frame takes its original's parameters). The one fact behind «Застосувати параметри» and «Згенерувати ще раз». */
  hasParams: boolean;
  /** The picture can hold transparency (`canHoldTransparency`): the tile lies on the checkerboard. */
  transparent: boolean;
  /** What «Вибілити фон» reads of the frame (`whiteFactOf`); absent: not known. */
  white?: WhiteFact;
}

/** What a gallery tile can be. */
export type GalleryEntry = FrameEntry | PendingEntry;

/** A run of entries under one head (a request) or under none (the plain gallery). */
export interface GallerySection {
  key: string;
  /** The request this section's frames came from; absent in the plain gallery and in a standalone note's section. */
  turn?: TurnSummary;
  /** The upload this section's frames came in with: its head says who, when and how many; there is no prompt line. */
  upload?: ImportSummary;
  entries: GalleryEntry[];
  /** The plain gallery of a project lists its frames under day headings while they run in time order (`dayRuns`). */
  days?: true;
  /** The agent's notes under the tiles, oldest first; only a grouped section has any (a standalone note is a section of its own). */
  notes: NoteSummary[];
}

// A frame's tile is the same object for as long as the frame is, so a progress tick or a new page does not
// make every visible tile re-render.
/** The entry's `white` for a frame or a turn's summary of one, left out while it is not known. */
const whiteOf = (frame: Parameters<typeof whiteFactOf>[0]): { white?: WhiteFact } => {
  const white = whiteFactOf(frame);
  return white === undefined ? {} : { white };
};

const frameEntries = new WeakMap<Frame, FrameEntry>();
const summaryEntries = new WeakMap<TurnFrameSummary, FrameEntry>();

function entryOfFrame(frame: Frame): FrameEntry {
  let entry = frameEntries.get(frame);
  if (entry === undefined) {
    const deleted = trashSource(frame);
    const revivable = revivableName(frame);
    entry = {
      kind: 'frame',
      key: `all:${frame.id}`,
      id: frame.id,
      cardId: cardIdOf(frame),
      versions: frame.versionCount ?? 1,
      ...(frame.jobId === undefined ? {} : { jobId: frame.jobId }),
      projectId: frame.projectId,
      ...(deleted === undefined ? {} : { trashSource: deleted }),
      ...(revivable === undefined ? {} : { revivable }),
      at: frame.createdAt,
      width: frame.width,
      height: frame.height,
      vote: frame.vote,
      favorite: frame.favorite === true,
      comment: frame.comment ?? null,
      agent: frame.author !== 'user',
      agentHint: authorLabel(frame.author).hint,
      imported: frame.origin === 'imported',
      uploaded: frame.origin === 'imported' && frame.upload !== undefined,
      badge: badgeOfMode(frame.mode, frame),
      model: frame.origin === 'generated' ? frame.model : null,
      hasParams: hasParams(frame),
      transparent: canHoldTransparency(frame),
      ...whiteOf(frame),
    };
    frameEntries.set(frame, entry);
  }
  return entry;
}

function entryOfSummary(
  frame: TurnFrameSummary,
  sectionKey: string,
  model: ModelId | null,
): FrameEntry {
  let entry = summaryEntries.get(frame);
  if (entry?.key.startsWith(sectionKey) !== true) {
    entry = {
      kind: 'frame',
      key: `${sectionKey}:${frame.id}`,
      id: frame.id,
      cardId: cardIdOf(frame),
      versions: frame.versionCount ?? 1,
      width: frame.width,
      height: frame.height,
      vote: frame.vote,
      favorite: frame.favorite === true,
      comment: frame.comment ?? null,
      agent: false,
      agentHint: '',
      imported: model === null,
      uploaded: false,
      badge: frame.mode === undefined ? null : badgeOfMode(frame.mode, frame),
      model,
      hasParams: model !== null,
      transparent: canHoldTransparency(frame),
      ...whiteOf(frame),
    };
    summaryEntries.set(frame, entry);
  }
  return entry;
}

/** What the gallery is made of. */
export interface SectionsInput {
  /** The finished frames, newest first (the plain gallery). */
  frames: readonly Frame[];
  /** The generation turns with their notes, and the standalone notes, newest first (the grouped gallery). */
  turns: readonly TurnListEntry[];
  /** The jobs that wait or run in the project on screen. */
  jobs: readonly Job[];
  grouped: boolean;
  /**
   * Keep the frames that pass this vote filter (the grouped gallery's own filter; the plain one asks the studio). Only a
   * view that leaves the frames without a vote out (`votedOnly`) drops the pending tiles and the notes: neither has a vote.
   */
  vote?: VoteFilter | undefined;
  /** Frames to leave out wherever the lists still hold them: the anonymous session's deletes waiting for their «Скасувати». */
  hidden?: ReadonlySet<FrameId> | undefined;
  /** The plain gallery is a project's own (not «Обране», «Кошик» or a collection, which sort by something else): it stands under day headings while its tiles run in time order (`dayRuns`). */
  days?: boolean | undefined;
  /** The queue's count of each request in its spell (`system.status`): the pending tile's «2 / 4»; absent, a tile counts the live jobs it knows. */
  turnProgress?: readonly QueueTurnProgress[] | undefined;
}

/** Whether the view leaves out the frames without a vote (`unvoted` is not among its buckets): a pending tile and an agent's note have no vote, so neither shows. */
export function votedOnly(vote: VoteFilter | undefined): boolean {
  return !passesVote(undefined, vote);
}

/** Whether a grouped section lists a frame of its slice: active, passing the vote filter, and not waiting to be deleted (`SectionsInput.hidden`). */
function isListed(frame: TurnFrameSummary, input: SectionsInput): boolean {
  return (
    frame.status === 'active' &&
    passesVote(frame.vote, input.vote) &&
    input.hidden?.has(frame.id) !== true
  );
}

/** The plain gallery: one section with the pending tiles, then every frame once, newest first. */
function plainSections(input: SectionsInput, lookups: TurnLookups): GallerySection[] {
  const seen = new Set<FrameId>();
  const entries: GalleryEntry[] = pendingOf(input.jobs, 'all', lookups);
  for (const frame of input.frames) {
    if (!seen.has(frame.id) && input.hidden?.has(frame.id) !== true) {
      seen.add(frame.id);
      entries.push(entryOfFrame(frame));
    }
  }
  if (entries.length === 0) {
    // an empty project says so (the empty state draws the first row of ghosts)
    return [];
  }
  return [
    { key: 'all', entries, notes: [], ...(input.days === true ? { days: true as const } : {}) },
  ];
}

/**
 * One group: the request's own pending tiles, then its frames that pass the vote filter, newest
 * first as in the plain gallery (`turns.list` lists them oldest first), so a finished frame takes
 * its tile's place here too.
 */
function groupSection(
  { turn, frames, notes }: TurnListItem,
  input: SectionsInput,
  lookups: TurnLookups,
): GallerySection {
  const key = turn.id;
  const entries: GalleryEntry[] = pendingOf(
    input.jobs.filter((job) => job.turnId === turn.id),
    key,
    lookups,
  );
  const shown = frames.filter((frame) => isListed(frame, input)).reverse();
  entries.push(...shown.map((frame) => entryOfSummary(frame, key, turn.model)));
  return {
    key,
    turn: countedTurn(turn, frames.length),
    entries,
    notes: votedOnly(input.vote) ? [] : notes,
  };
}

/**
 * The turn as its head reads it. `count` is the number of the request's jobs, so the twin turn that moving frames makes in the
 * target project (frames, no jobs) would read «×0»: it counts the frames it holds instead.
 */
function countedTurn(turn: TurnSummary, frames: number): TurnSummary {
  return turn.count === 0 && frames > 0 ? { ...turn, count: frames } : turn;
}

/**
 * One upload's group: the pictures one `frames.import` call added, newest first as everywhere, under a head
 * that says who uploaded, when and how many. Only its vote filter applies (the server already left out trashed frames).
 */
function importSection({ upload, frames }: ImportListItem, input: SectionsInput): GallerySection {
  const key = upload.id;
  const shown = frames.filter((frame) => isListed(frame, input)).reverse();
  return {
    key,
    upload,
    entries: shown.map((frame) => entryOfSummary(frame, key, null)),
    notes: [],
  };
}

/** The time of the oldest entry the loaded pages hold; undefined while none is loaded. A request older than it is on a page not loaded yet. */
function oldestLoaded(turns: readonly TurnListEntry[]): string | undefined {
  return turns
    .map((entry) =>
      isGenerateItem(entry)
        ? entry.turn.createdAt
        : isImportItem(entry)
          ? entry.upload.createdAt
          : entry.note.createdAt,
    )
    .reduce<string | undefined>(
      (oldest, at) => (oldest === undefined || at < oldest ? at : oldest),
      undefined,
    );
}

/**
 * The groups of requests whose page is not loaded yet but whose jobs wait or run: the work is drawn where the tiles view
 * draws it, in a group built from the jobs, after the loaded groups by time. A job counts only when it is older than the
 * oldest loaded entry; a newer one belongs to a request whose `turn.created` has not arrived. The group has the key of the
 * request, so the page that brings the real group replaces it, never beside it. A procedure's job (`beyond`) on a card no loaded
 * frame holds is drawn the same way in a group keyed by the card, which gives way once the card's tile stands and carries the work.
 */
function unloadedSections(
  input: SectionsInput,
  lookups: TurnLookups,
  beyond: readonly Job[],
): GallerySection[] {
  const { turnOf } = lookups;
  const oldest = oldestLoaded(input.turns);
  if (oldest === undefined) {
    return [];
  }
  const byTurn = new Map<TurnId, Job[]>();
  for (const job of input.jobs) {
    if (turnOf(job.turnId) === undefined && job.createdAt < oldest) {
      byTurn.set(job.turnId, [...(byTurn.get(job.turnId) ?? []), job]);
    }
  }
  // a procedure's job on a card whose page is not loaded: one group a card, keyed by it, gone once the card's tile stands
  const byCard = new Map<CardId, Job[]>();
  for (const job of beyond) {
    if (job.cardId !== undefined) {
      byCard.set(job.cardId, [...(byCard.get(job.cardId) ?? []), job]);
    }
  }
  return [
    ...[...byTurn.entries()].map(([turnId, jobs]) => builtSection(turnId, turnId, jobs, lookups)),
    // a card's group is headed by its oldest job's own turn; a card with no job here builds none
    ...[...byCard.entries()].flatMap(([cardId, jobs]) => {
      const [first] = jobs;
      return first === undefined
        ? []
        : [builtSection(`card:${cardId}`, first.turnId, jobs, lookups)];
    }),
  ].sort((a, b) => (b.turn?.createdAt ?? '').localeCompare(a.turn?.createdAt ?? ''));
}

/** A group drawn from the jobs alone: the head says what the oldest of them knows (its author, time, prompt and model). */
function builtSection(
  key: string,
  turnId: TurnId,
  jobs: readonly Job[],
  lookups: TurnLookups,
): GallerySection {
  const first = jobs.reduce((one, job) => (job.createdAt < one.createdAt ? job : one));
  const turn: TurnSummary = {
    id: turnId,
    kind: 'generate',
    author: first.author,
    createdAt: first.createdAt,
    prompt: first.prompt ?? '',
    profile: first.settled?.profile ?? DEFAULT_PROFILE_NAME,
    model: first.model,
    mode: first.mode,
    count: jobs.length,
  };
  return { key, turn, entries: pendingOf([...jobs], key, lookups), notes: [] };
}

/** A note about no turn is a group of its own, at the place its time gives it in the feed. */
function noteSection(note: NoteSummary): GallerySection {
  return { key: note.id, entries: [], notes: [note] };
}

/**
 * Puts the work on a card (the jobs with a `cardId`) on the tile of that card, wherever it stands: the plain
 * gallery's or the group the card began under. A card with no tile on screen has its work in the queue window alone. The
 * sections whose tiles take no work stay the same objects.
 */
function routeWork(
  sections: readonly GallerySection[],
  jobs: readonly Job[],
  lookups: TurnLookups,
): GallerySection[] {
  const byCard = new Map<CardId, Job[]>();
  for (const job of jobs) {
    if (job.cardId !== undefined) {
      byCard.set(job.cardId, [...(byCard.get(job.cardId) ?? []), job]);
    }
  }
  const work = new Map<CardId, PendingEntry>();
  for (const [cardId, cardJobs] of byCard) {
    const entry = workOf(cardId, cardJobs, lookups.turnOf, lookups.arrivalOf);
    if (entry !== undefined) {
      work.set(cardId, placed(entry, lookups.progressOf(entry.turnId)));
    }
  }
  if (work.size === 0) {
    return [...sections];
  }
  return sections.map((section) =>
    section.entries.some((entry) => entry.kind === 'frame' && work.has(entry.cardId))
      ? {
          ...section,
          entries: section.entries.map((entry) => {
            const next = entry.kind === 'frame' ? work.get(entry.cardId) : undefined;
            return next === undefined ? entry : { ...entry, work: next };
          }),
        }
      : section,
  );
}

/**
 * The gallery's sections:one section of the pending tiles followed by the frames, newest
 * first; or, grouped, one section per request with its own pending tiles first and the agent's notes
 * about it after its tiles, and a section of its own for a note about no request (notes are never in the
 * plain gallery, and «Вподобані» and «Дизлайкнуті» hide them), and one per upload (`frames.import`) with the pictures it added.
 * A grouped section that ends up empty (every frame filtered out, nothing pending, no note) is left out. Only jobs of a
 * request in `turns` show in a group; the others wait for their request to arrive. A job that makes a version of a card
 * (`Job.cardId`) is no pending tile of its own: `routeWork` draws it on its card's tile. A job of a request's own card (`Job.batch`) is
 * the request's pending tile until the card's first frame stands, which then carries the rest as its work.
 */
export function buildSections(input: SectionsInput): GallerySection[] {
  const lookups = turnLookups(input.turns, input.turnProgress ?? []);
  const { tiled, work, beyond } = splitCardJobs(
    input.jobs,
    input.grouped ? input.turns.flatMap(framesOf) : input.frames,
  );
  // the plain gallery lists every frame its page holds; only the grouped one has cards beyond what is loaded
  return routeWork(
    sectionsOf({ ...input, jobs: tiled }, lookups, input.grouped ? beyond : []),
    work,
    lookups,
  );
}

/** The frames a generation turn or an upload holds. */
const framesOf = (item: TurnListEntry): readonly TurnFrameSummary[] =>
  isGenerateItem(item) || isImportItem(item) ? item.frames : [];

function sectionsOf(
  input: SectionsInput,
  lookups: TurnLookups,
  beyond: readonly Job[],
): GallerySection[] {
  if (!input.grouped) {
    return plainSections(input, lookups);
  }
  const loaded = input.turns
    .flatMap((item) => {
      if (isGenerateItem(item)) {
        return [groupSection(item, input, lookups)];
      }
      if (isImportItem(item)) {
        return [importSection(item, input)];
      }
      return votedOnly(input.vote) ? [] : [noteSection(item.note)];
    })
    .filter((section) => section.entries.length > 0 || section.notes.length > 0);
  return [...loaded, ...unloadedSections(input, lookups, beyond)];
}

/** The card of each finished frame in display order (the frame store follows a card whose main changed, `setOrder`). */
export function frameCards(sections: readonly GallerySection[]): Map<FrameId, CardId> {
  const cards = new Map<FrameId, CardId>();
  for (const section of sections) {
    for (const entry of section.entries) {
      if (entry.kind === 'frame') {
        cards.set(entry.id, entry.cardId);
      }
    }
  }
  return cards;
}

/** The ids of the finished frames in display order (what Shift+click ranges and Ctrl+A walk), once each. */
export function frameOrder(sections: readonly GallerySection[]): FrameId[] {
  const seen = new Set<FrameId>();
  for (const section of sections) {
    for (const entry of section.entries) {
      if (entry.kind === 'frame') {
        seen.add(entry.id);
      }
    }
  }
  return [...seen];
}
