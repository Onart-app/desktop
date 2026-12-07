import { FrameSchema, JobSchema, passesFavorite, passesVote } from '@onart/contracts';

import { inFakeCollection } from './fake-collections.ts';
import { fakeId } from './fake-ids.ts';
import { cropApi } from './fake-crop.ts';
import { duplicateApi } from './fake-duplicate.ts';
import { importApi } from './fake-import.ts';
import { makeFakeStudio } from './fake-studio.ts';
import { noPurgeHolds, purgeApi, trashApi } from './fake-trash.ts';
import { inFakeWorkspace } from './fake-workspaces.ts';
import { cardsApi } from './fake-gallery-cards.ts';
import { arrangeApi, orderApi, relocateApi } from './fake-gallery-place.ts';
import { withReferences } from './fake-models.ts';
import { modelInfoFixture } from './fixtures.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { FakeStudio } from './fake-studio.ts';
import type {
  Frame,
  FrameCropRect,
  FramesArrangeInput,
  FramesOrderInput,
  GenerationRequest,
  ImportRefusalReason,
  Job,
  ModelInfo,
  NoteSummary,
  PostProcessRequest,
  Turn,
  TurnListEntry,
  Vote,
  VoteFilter,
} from '@onart/contracts';

let serial = 0;

// ids and the imported frame live in their own files (this one is long); tests import them from here
export { fakeId } from './fake-ids.ts';
export { fakeImported } from './fake-import.ts';

const PATHS = { win: 'E:\\out\\x.png', wsl: '/mnt/e/out/x.png' };

/** A frame as `frames.list` returns it, built through the contract's schema; override what the test cares about. */
export function fakeFrame(overrides: Record<string, unknown> = {}): Frame {
  serial += 1;
  return FrameSchema.parse({
    id: fakeId('frm', serial),
    key: 'a'.repeat(64),
    imageSha256: 'b'.repeat(64),
    projectId: fakeId('prj', 1),
    threadId: fakeId('thr', 1),
    turnId: fakeId('trn', 1),
    jobId: fakeId('job', serial),
    author: 'user',
    model: 'stub',
    adapterVersion: '1',
    engineVersion: '1',
    mode: 'txt2img',
    profile: 'standard',
    prompt: `prompt ${String(serial)}`,
    promptResolved: `prompt ${String(serial)}`,
    negative: '',
    seed: serial,
    width: 1024,
    height: 768,
    steps: 25,
    cfg: 4,
    transparent: false,
    refs: [],
    loras: [],
    parentId: null,
    warnings: [],
    timings: { queueMs: 0, runMs: 1 },
    createdAt: '2026-10-17T10:00:00.000Z',
    files: { image: PATHS, sidecar: PATHS },
    status: 'active',
    ...overrides,
  });
}

/** A job as `jobs.list` returns it. */
export function fakeJob(overrides: Record<string, unknown> = {}): Job {
  serial += 1;
  return JobSchema.parse({
    id: fakeId('job', serial),
    turnId: fakeId('trn', 1),
    projectId: fakeId('prj', 1),
    threadId: fakeId('thr', 1),
    author: 'user',
    model: 'stub',
    mode: 'txt2img',
    seed: serial,
    state: 'queued',
    priority: 10,
    attempts: 0,
    createdAt: '2026-10-17T10:00:00.000Z',
    ...overrides,
  });
}

/** What the gallery asked of `frames.list`. */
interface FramesListCall {
  workspaceId?: string;
  projectId?: string;
  trashed?: boolean;
  vote?: VoteFilter;
  favorite?: boolean;
  collection?: string;
  author?: 'user' | 'agent';
  limit?: number;
  cursor?: string;
}

/** A fake studio that also serves the gallery: pages of frames and turns, jobs, votes, trash, reveal and post-processing. */
export interface FakeGallery {
  studio: FakeStudio;
  /** Every frame, newest first. */
  frames: Frame[];
  /** The jobs `jobs.list` answers with (it honours `states`). */
  jobs: Job[];
  /** The feed `turns.list` pages through, newest first: generation turns (with their `notes`) and standalone notes. */
  turns: TurnListEntry[];
  /** What `models.list` answers: one model, `stub` (the frames' model), with a detail profile and an image-to-image mode. */
  models: ModelInfo[];
  /** When set, `generate.submit` answers from the cache with this frame instead of queueing a job. */
  cachedFrame: Frame['id'] | null;
  /** `frames.arrange`: the calls it was asked, and the `was` it answers for the time order (empty: the project was in time order already). */
  arranged: { calls: FramesArrangeInput[]; was: string[] };
  calls: {
    framesList: FramesListCall[];
    /** The ids `frames.get` was asked for (the hint of a tile, the viewer). */
    framesGet: string[];
    turnsList: unknown[];
    jobsList: number;
    vote: { ids: string[]; vote: Vote | null }[];
    /** What `frames.favorite` was asked. */
    favorite: { ids: string[]; favorite: boolean }[];
    /** What `frames.comment` was asked: the frame and the text (null deletes). */
    comment: { id: string; comment: string | null }[];
    trash: string[][];
    /** What `frames.duplicate` was asked: the ids. */
    duplicate: string[][];
    /** What `frames.crop` was asked: the frame and the rectangle. */
    crop: { id: string; rect: FrameCropRect }[];
    /** What `frames.order` was asked; the fake puts the frames there in `frames` and sends `frames.reordered`. */
    order: FramesOrderInput[];
    restore: string[][];
    /** What `frames.restore` was asked whole: the ids and, when the frames go to another project, that project. */
    restoreInto: { ids: string[]; projectId?: string }[];
    /** What `frames.move` was asked: the ids and the target project. */
    move: { ids: string[]; projectId: string }[];
    /** What `frames.purge` was asked: the ids (live ones with `active`, one version alone with `versionOnly`, rows only with `forget`), or `all`. */
    purge: ({ ids: string[]; versionOnly?: true; active?: true; forget?: true } | { all: true })[];
    reveal: string[];
    postprocess: PostProcessRequest[];
    /** The frames `turns.sheet` was asked to lay out, in order. */
    sheet: string[][];
    submit: GenerationRequest[];
    /** What `frames.import` was asked: the project, the thread when given and the names of the files. */
    import: { projectId: string; threadId?: string; names: string[] }[];
  };
  /** When set, `frames.move` refuses once with this typed `CONFLICT` reason (`in-use`, `moving`), changing nothing. */
  moveRefusal: string | null;
  /** When set, `frames.trash` refuses once with this typed `CONFLICT` reason (`in-use`), changing nothing. */
  trashRefusal: string | null;
  /** When set, `frames.duplicate` refuses once with this typed `CONFLICT` reason (`unreachable`, `unreadable`, `moving`), copying nothing. */
  duplicateRefusal: string | null;
  /** Frames whose drive is not there: a named `frames.purge` of one refuses `unreachable` (until it is called with `forget`), `all` leaves it and names it. */
  purgeUnreachable: string[];
  /** Frames whose move waits on a drive that is there: a named `frames.purge` of one refuses `unsettled`, `all` leaves it and names it; `forget` refuses it too. */
  purgeUnsettled: string[];
  /** Frames whose drive did not answer: a named `frames.purge` of one refuses `unreadable`, `all` leaves it and names it; `forget` refuses it too. */
  purgeUnreadable: string[];
  /** Frames a job reads: a named `frames.purge` of one refuses `in-use` whole, `all` leaves it (the answer does not name it). */
  purgeInUse: string[];
  /** When set, the purge call with this number (1 is the first) rejects once with a plain failure, as a file that will not go does. */
  purgeFailAt: number | null;
  /** Frames on a drive that is there: `forget` of one refuses `reachable` (only a delete with the files may end it). */
  purgeReachable: string[];
  /** When set, the next `frames.trash` trashes this many of its frames and then fails, as a file that will not move does. */
  trashFailAfter: number | null;
  /** When set, `frames.import` waits for it before it answers (a test holds an upload to see the wait). */
  importHold: Promise<void> | null;
  /** Files `frames.import` refuses, by name. */
  importRefusals: Record<string, ImportRefusalReason>;
  /** Puts a frame on top and sends `frame.created`, as the studio does. */
  create: (frame: Frame) => void;
  /**
   * An agent posts a note (`onart post`): it goes under `about`'s group (a generation turn of `turns`), or alone on top when
   * `about` is absent, and `turn.created` is sent with the note's turn (in `projectId`, the first project by default).
   */
  postNote: (note: NoteSummary, about?: string, projectId?: string) => void;
  /** Replaces a job in `jobs` and sends `job.updated`. */
  updateJob: (job: Job) => void;
  /** The frame at `index` of `frames`; fails the test when there is none. */
  at: (index: number) => Frame;
}

/** One page of `items` from the offset the opaque cursor holds. */
const page = <T>(items: readonly T[], limit: number | undefined, cursor: string | undefined) => {
  const from = cursor === undefined ? 0 : Number(cursor);
  const size = limit ?? items.length;
  const end = from + size;
  return { items: items.slice(from, end), nextCursor: end < items.length ? String(end) : null };
};

/** Sends an event down the fake studio's stream. */
type Send = (type: string, data: unknown) => void;

/** Applies `apply` to the frames of `ids`, sends `frame.updated` and answers the frames as they are now. */
function changeFrames(gallery: FakeGallery, send: Send) {
  return (ids: string[], apply: (frame: Frame) => Frame): { items: Frame[] } => {
    gallery.frames = gallery.frames.map((frame) => (ids.includes(frame.id) ? apply(frame) : frame));
    send('frame.updated', { ids });
    return structuredClone({ items: gallery.frames.filter((frame) => ids.includes(frame.id)) });
  };
}

/** `frames.*` over the gallery's frames: paged lists, get, votes, trash, restore, move and reveal. */
function framesApi(gallery: FakeGallery, send: Send) {
  const change = changeFrames(gallery, send);
  return {
    list: (input: FramesListCall) => {
      gallery.calls.framesList.push(input);
      const items = gallery.frames.filter(
        (frame) =>
          frame.status === (input.trashed === true ? 'trashed' : 'active') &&
          (input.projectId === undefined || frame.projectId === input.projectId) &&
          inFakeWorkspace(gallery.studio, frame, input.workspaceId) &&
          passesVote(frame.vote, input.vote) &&
          passesFavorite(frame.favorite, input.favorite) &&
          (input.collection === undefined ||
            inFakeCollection(gallery.studio, frame.id, input.collection)) &&
          (input.author === undefined || (input.author === 'user') === (frame.author === 'user')),
      );
      return Promise.resolve(structuredClone(page(items, input.limit, input.cursor)));
    },
    get: (input: { id: string }) => {
      gallery.calls.framesGet.push(input.id);
      const found = gallery.frames.find((frame) => frame.id === input.id);
      return found === undefined
        ? Promise.reject(new Error('no such frame'))
        : Promise.resolve(structuredClone(found));
    },
    vote: (input: { ids: string[]; vote: Vote | null }) => {
      gallery.calls.vote.push(input);
      return Promise.resolve(
        change(input.ids, (frame) => ({ ...frame, vote: input.vote ?? undefined })),
      );
    },
    favorite: (input: { ids: string[]; favorite: boolean }) => {
      gallery.calls.favorite.push(input);
      return Promise.resolve(
        change(input.ids, (frame) => ({ ...frame, favorite: input.favorite })),
      );
    },
    comment: (input: { id: string; comment: string | null }) => {
      gallery.calls.comment.push(input);
      const text = input.comment?.trim() ?? '';
      const comment = text === '' ? null : text;
      return Promise.resolve(
        structuredClone(change([input.id], (frame) => ({ ...frame, comment })).items[0]),
      );
    },
    trash: trashApi(gallery, change),
    ...duplicateApi(gallery, send),
    ...cropApi(gallery, send),
    ...orderApi(gallery, send),
    ...arrangeApi(gallery, send),
    ...cardsApi(gallery, send),
    ...relocateApi(gallery, change),
    purge: purgeApi(gallery, send),
    reveal: (input: { id: string }) => {
      gallery.calls.reveal.push(input.id);
      return Promise.resolve({ path: PATHS });
    },
    ...importApi(gallery, send),
  };
}

/** `turns.list`, `jobs.list`, `postprocess.run`, `models.list` and `generate.submit` over the gallery's arrays. */
function queueApi(gallery: FakeGallery) {
  return {
    turns: {
      list: (input: {
        projectId: string;
        author?: 'user' | 'agent';
        limit?: number;
        cursor?: string;
      }) => {
        gallery.calls.turnsList.push(input);
        const byAuthor = (author: string): boolean =>
          input.author === undefined || (input.author === 'user') === (author === 'user');
        const feed = gallery.turns
          .filter((entry) =>
            byAuthor(
              'turn' in entry
                ? entry.turn.author
                : entry.kind === 'import'
                  ? entry.upload.author
                  : entry.note.author,
            ),
          )
          .map((entry) =>
            'turn' in entry
              ? { ...entry, notes: entry.notes.filter((note) => byAuthor(note.author)) }
              : entry,
          );
        return Promise.resolve(structuredClone(page(feed, input.limit, input.cursor)));
      },
      sheet: (input: { frameIds: string[] }) => {
        gallery.calls.sheet.push(input.frameIds);
        return Promise.resolve({
          png: btoa('PNG-bytes'),
          width: 64,
          height: 36,
          frames: input.frameIds.length,
        });
      },
    },
    jobs: {
      list: (input: { states?: string[] }) => {
        gallery.calls.jobsList += 1;
        return Promise.resolve(
          structuredClone(gallery.jobs.filter((job) => input.states?.includes(job.state) ?? true)),
        );
      },
    },
    models: { list: () => Promise.resolve(structuredClone(gallery.models)) },
    generate: {
      submit: (input: GenerationRequest) => {
        gallery.calls.submit.push(input);
        const cached =
          gallery.cachedFrame === null
            ? []
            : [{ jobId: fakeId('job', 9), frameId: gallery.cachedFrame }];
        return Promise.resolve({
          turnId: fakeId('trn', 9),
          jobIds: [fakeId('job', 9)],
          cached,
          warnings: [],
        });
      },
    },
    postprocess: {
      run: (input: PostProcessRequest) => {
        gallery.calls.postprocess.push(input);
        return Promise.resolve({
          turnId: fakeId('trn', 9),
          jobIds: [fakeId('job', 9)],
          cached: [],
          warnings: [],
        });
      },
    },
  };
}

/** The record of calls a fresh fake gallery starts with: every list empty. */
function newCalls(): FakeGallery['calls'] {
  return {
    framesList: [],
    framesGet: [],
    turnsList: [],
    jobsList: 0,
    vote: [],
    favorite: [],
    comment: [],
    trash: [],
    duplicate: [],
    crop: [],
    order: [],
    restore: [],
    restoreInto: [],
    move: [],
    purge: [],
    reveal: [],
    postprocess: [],
    sheet: [],
    submit: [],
    import: [],
  };
}

/**
 * Builds a `FakeGallery` on a fresh `FakeStudio`: its client keeps the shell's answers and gains the
 * gallery's procedures, over arrays the test fills. `studio.emit` carries the events.
 */
export function makeFakeGallery(): FakeGallery {
  const studio = makeFakeStudio();
  let eventId = 0;
  const send: Send = (type, data) => {
    eventId += 1;
    studio.emit({ id: eventId, type, at: '2026-10-17T10:00:00.000Z', data });
  };
  const gallery: FakeGallery = {
    studio,
    frames: [],
    jobs: [],
    turns: [],
    models: [withReferences({ ...modelInfoFixture(), id: 'stub', default: true })],
    cachedFrame: null,
    arranged: { calls: [], was: [] },
    calls: newCalls(),
    moveRefusal: null,
    trashRefusal: null,
    duplicateRefusal: null,
    ...noPurgeHolds(),
    trashFailAfter: null,
    importHold: null,
    importRefusals: {},
    create: (frame) => {
      gallery.frames.unshift(frame);
      send('frame.created', frame);
    },
    postNote: (note, about, projectId = gallery.studio.projects[0]?.id ?? fakeId('prj', 1)) => {
      const home =
        about === undefined
          ? undefined
          : gallery.turns.find((entry) => 'turn' in entry && entry.turn.id === about);
      if (home !== undefined && 'turn' in home) {
        home.notes.push(note);
      } else {
        gallery.turns.unshift({ kind: 'note', note });
      }
      const turn: Turn = {
        kind: 'note',
        id: note.id,
        projectId,
        threadId: fakeId('thr', 1),
        author: note.author,
        message: note.message,
        createdAt: note.createdAt,
        ...(note.frames.length === 0 ? {} : { frameIds: note.frames.map((frame) => frame.id) }),
        ...(about === undefined ? {} : { aboutTurnId: about as Turn['id'] }),
      } as Turn;
      send('turn.created', turn);
    },
    updateJob: (job) => {
      gallery.jobs = gallery.jobs.map((item) => (item.id === job.id ? job : item));
      send('job.updated', job);
    },
    at: (index) => {
      const frame = gallery.frames[index];
      if (frame === undefined) {
        throw new Error(`the fake gallery has no frame ${String(index)}`);
      }
      return frame;
    },
  };
  // the panel's counts (`projects.list` entries) come from the gallery's frames
  studio.countFrames = (projectId) =>
    gallery.frames.filter((frame) => frame.projectId === projectId && frame.status === 'active')
      .length;
  const shell = studio.client as unknown as Record<string, Record<string, unknown>>;
  const queue = queueApi(gallery);
  studio.client = {
    ...shell,
    frames: { ...shell.frames, ...framesApi(gallery, send) },
    turns: { ...shell.turns, ...queue.turns },
    jobs: { ...shell.jobs, ...queue.jobs },
    postprocess: { ...shell.postprocess, ...queue.postprocess },
    models: { ...shell.models, ...queue.models },
    generate: { ...shell.generate, ...queue.generate },
  } as unknown as StudioClient;
  return gallery;
}
