/**
 * The doors the closed-session test walks: every procedure an agent may call is either a `DOOR` (its valid
 * calls, and the calls that name the session) or `STATELESS` (holds nothing of the session and names none, with the reason).
 */
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';

import { waitFor } from '@onart/contracts/testing';

import { mapStrings } from '../anonymous-scope.ts';
import { SESSION_MARKER } from './session-jobs.ts';

import type { Client } from './studio-world.ts';
import type {
  AnonymousSession,
  FrameId,
  JobId,
  LlmTaskId,
  ProjectId,
  ThreadId,
  TurnId,
  WorkspaceId,
} from '@onart/contracts';

/** What the walk names of the session: every id it could be learned by. */
export interface Session extends AnonymousSession {
  readonly threadId: ThreadId;
  readonly frameId: FrameId;
  readonly turnId: TurnId;
  readonly jobId: JobId;
  readonly taskId: LlmTaskId;
  /** A normal project, its frame and its workspace, to mix with the session's. */
  readonly realId: ProjectId;
  readonly realFrameId: FrameId;
  readonly realWorkspaceId: WorkspaceId;
  /** The session's folder on disk: a file in it is the session's too. */
  readonly folder: string;
}

/**
 * The calls of a procedure: valid ones naming nothing of the session (answers are scanned) and ones naming it (answered as the
 * same calls naming ids and paths that never existed, `unknownTwin`).
 */
export interface Door {
  readonly clean?: readonly unknown[];
  readonly naming?: (session: Session) => readonly unknown[];
  /** The procedure waits for the GPU lane, which the session's running job holds: its `naming` calls are made once that job ends. */
  readonly late?: true;
}

/** A call naming the session beside its twin naming nothing, and the pairs that tell the two apart in an answer. */
export interface Twin {
  /** `input` with each id or path of the session swapped for one that never existed. */
  readonly input: unknown;
  /** Each value of the session beside the one that took its place. */
  readonly pairs: readonly (readonly [string, string])[];
}

/**
 * The twin of `input`: every id of the session in it is swapped for an id of the same kind that names nothing, and every path
 * inside the session's folder for one under a folder that is not there (the same depth and file name). The same value
 * is always swapped for the same one.
 */
export const unknownTwin = (session: Session, input: unknown): Twin => {
  const ids: readonly string[] = [
    session.workspaceId,
    session.projectId,
    session.threadId,
    session.frameId,
    session.turnId,
    session.jobId,
    session.taskId,
  ];
  const pairs = new Map<string, string>();
  const known = (text: string): string | undefined => {
    if (ids.includes(text)) {
      return `${text.slice(0, text.indexOf('_'))}_${String(pairs.size).padStart(10, 'z')}`;
    }
    const inside = isAbsolute(text) ? relative(session.folder, text) : '..';
    if (inside.startsWith('..')) {
      return undefined;
    }
    // the folder itself is as it is with no session: only the paths below it have a twin
    return inside === ''
      ? text
      : join(session.folder, 'wsp_zzzzzzzzzz', ...inside.split(sep).slice(1));
  };
  const swapped = mapStrings(input, (text) => {
    const twin = pairs.get(text) ?? known(text);
    if (twin === undefined) {
      return text;
    }
    pairs.set(text, twin);
    return twin;
  });
  return { input: swapped, pairs: [...pairs] };
};

/**
 * The events a client's stream carries: it opens at the start of the log, so the replay and the live part both count.
 * `through(id)` resolves once an event with that id or a later one has come (the stream delivers in order), and fails at once,
 * naming the stream and how it ended, when the stream ended before that; `stop` ends it.
 */
export const collect = (client: Client, name: string) => {
  const control = new AbortController();
  const seen: unknown[] = [];
  let ended: string | undefined;
  const opened = (async () => {
    try {
      const stream = await client.events(undefined, { lastEventId: '0', signal: control.signal });
      for await (const event of stream) {
        seen.push(event);
      }
      ended = 'finished';
    } catch (error) {
      ended = `failed: ${String(error)}`;
    }
  })();
  const reached = (id: number): boolean => seen.some((event) => (event as { id: number }).id >= id);
  return {
    through: (id: number) =>
      waitFor(
        () => {
          if (ended !== undefined && !reached(id)) {
            throw new Error(
              `${name}'s stream ended (${ended}) after ${String(seen.length)} events, before event ${String(id)}`,
            );
          }
          return reached(id);
        },
        `${name}'s stream to reach event ${String(id)}`,
      ),
    stop: async (): Promise<unknown[]> => {
      control.abort();
      await opened;
      return seen;
    },
  };
};

const PNG = (): File =>
  new File([new Uint8Array([137, 80, 78, 71])], 'a.png', { type: 'image/png' });
const AGENT = 'agent:cli';
const NOTHING = [undefined] as const;

/**
 * The procedures that hold no studio state of the session and name none, by why they are not called: each reason lists its
 * procedures, separated by spaces.
 */
const STATELESS_BY_REASON: Readonly<Record<string, string>> = {
  'the engine install': 'environment.cancel environment.install environment.sync',
  'the app’s own update, which waits for the studio’s work (a session that holds frames is some) and touches no frame':
    'update.apply update.cancel',
  'a catalog download':
    'helpers.cancel helpers.download llm.cancelDownload llm.download loras.cancelDownload loras.download models.cancelDownload models.deleteLeftover models.dismissFailed models.download models.downloads models.endedDownloads models.install',
  'Hugging Face, OpenModelDB and GitHub':
    'helpers.detail helpers.facets helpers.list llm.hubDetail llm.hubFacets llm.hubList loras.hubDetail loras.hubFacets loras.hubList models.catalog models.catalogFacets models.detail',
  'a model or LoRA file':
    'helpers.delete helpers.undoDelete llm.delete llm.deleteFile llm.undoDelete loras.delete loras.setTriggerWords loras.undoDelete models.delete models.deleteFile models.undoDelete',
  'Explorer on a model folder, on the user’s screen':
    'helpers.openFolder llm.openFolder loras.openFolder models.openFolder models.revealFile settings.openFolder',
  'the shared models and engines (memory stays shared)':
    'memory.cancel memory.load memory.unload system.free system.load system.startEngine system.stopEngine llm.restart',
  'what an installed LoRA file’s own header and card recommend, which hold nothing of the session':
    'loras.recommended',
  'the user’s saved texts and profiles':
    'presets.delete presets.list presets.rename presets.reorder presets.restoreBuiltin presets.save presets.update profiles.delete profiles.rename profiles.save profiles.update',
  'the board’s notes, whose ids no session ever holds (an edit or a delete names a note alone)':
    'board.note.delete board.note.edit',
  'the user’s collections, which hold no frame of the session (a rename names a collection alone)':
    'collections.delete collections.rename',
  'the settings, the MCP switch and the LLM source':
    'agent.retry settings.set settings.testLlm llm.models cloud.check',
  'the queue: the clear and the stop of the studio keep the session by their own tests (anonymous-closed-api.test.ts)':
    'queue.clear system.shutdown',
  'a name check that never shows the session (anonymous-api.test.ts)': 'workspaces.add',
  'the settings and gallery files, read from and added to studio.db alone, which holds no row of the session':
    'transfer.cancel transfer.exportGallery transfer.exportSettings transfer.galleryContents transfer.importGallery transfer.importSettings transfer.previewGallery transfer.previewSettings transfer.status',
  // the user-only procedures `onart` and `onart mcp` still call (`AGENT_PLUMBING_PROCEDURES`)
  'the event stream, walked as a stream (live and replayed)': 'events',
  'a failed command’s outcome, an error code alone': 'agent.report',
};

/** Every procedure of {@link STATELESS_BY_REASON}. */
export const STATELESS_PROCEDURES: readonly string[] = Object.values(STATELESS_BY_REASON).flatMap(
  (names) => names.split(' '),
);

/** The agent-callable procedures that read or write studio state, with the calls of the walk. */
export const DOORS: Readonly<Record<string, Door>> = {
  'agent.calls': { clean: [{}] },
  'cloud.spend': { clean: NOTHING },
  'agent.skill': { clean: NOTHING },
  'agent.status': { clean: NOTHING },
  'assets.import': {
    naming: (s) => [
      { projectId: s.projectId, path: 'C:\\x\\a.png' },
      { projectId: s.realId, path: `${s.folder}\\${s.workspaceId}\\a.png` },
    ],
  },
  'assets.upload': { naming: (s) => [{ projectId: s.projectId, file: PNG() }] },
  'board.get': { naming: (s) => [{ workspaceId: s.workspaceId }] },
  'board.place': {
    naming: (s) => [
      { items: [{ kind: 'frame', id: s.frameId, x: 0, y: 0 }] },
      { items: [{ kind: 'section', id: s.projectId, x: 0, y: 0 }] },
      { items: [{ kind: 'frame', id: s.realFrameId, x: 0, y: 0, projectId: s.projectId }] },
    ],
  },
  'board.unplace': {
    naming: (s) => [
      { workspaceId: s.workspaceId, items: [{ kind: 'section', id: s.projectId }] },
      { workspaceId: s.realWorkspaceId, items: [{ kind: 'frame', id: s.frameId }] },
    ],
  },
  'board.note.add': {
    naming: (s) => [
      { workspaceId: s.workspaceId, text: 'x', x: 0, y: 0 },
      { workspaceId: s.realWorkspaceId, text: 'x', x: 0, y: 0, projectId: s.projectId },
    ],
  },
  'collections.add': { naming: (s) => [{ name: 'x', workspaceId: s.workspaceId }] },
  'collections.list': { clean: [{}], naming: (s) => [{ workspaceId: s.workspaceId }] },
  'collections.put': {
    naming: (s) => [{ id: 'col_0123456789', frameIds: [s.frameId] }],
  },
  'collections.take': {
    naming: (s) => [{ id: 'col_0123456789', frameIds: [s.frameId] }],
  },
  'draft.get': { naming: (s) => [{ workspaceId: s.workspaceId }] },
  'draft.set': {
    naming: (s) => [
      { workspaceId: s.workspaceId, draft: { prompt: 'x' } },
      { workspaceId: s.realWorkspaceId, draft: { refs: [s.frameId] } },
    ],
  },
  'environment.status': { clean: NOTHING },
  'update.status': { clean: NOTHING },
  'update.check': { clean: NOTHING },
  'https.status': { clean: NOTHING },
  'looks.materialIcons': { clean: NOTHING },
  'frames.comment': { naming: (s) => [{ id: s.frameId, comment: 'x' }] },
  'frames.crop': {
    naming: (s) => [{ id: s.frameId, rect: { left: 0, top: 0, width: 1, height: 1 } }],
  },
  'frames.duplicate': { naming: (s) => [{ ids: [s.frameId] }] },
  'frames.favorite': { naming: (s) => [{ ids: [s.frameId], favorite: true }] },
  'frames.get': { naming: (s) => [{ id: s.frameId }] },
  'frames.import': { naming: (s) => [{ projectId: s.projectId, files: [PNG()] }] },
  'frames.list': {
    clean: [{}, { limit: 50 }],
    naming: (s) => [
      { projectId: s.projectId },
      { workspaceId: s.workspaceId },
      { threadId: s.threadId },
      { turnId: s.turnId },
    ],
  },
  'frames.move': {
    naming: (s) => [
      { ids: [s.frameId], projectId: s.realId },
      { ids: [s.realFrameId], projectId: s.projectId },
    ],
  },
  'frames.areas': { naming: (s) => [{ frameId: s.frameId }] },
  'frames.arrange': { naming: (s) => [{ projectId: s.projectId, by: 'time' }] },
  'frames.order': {
    naming: (s) => [
      { frameIds: [s.frameId], to: 'first' },
      { frameIds: [s.realFrameId], before: s.frameId },
    ],
  },
  'frames.purge': {
    naming: (s) => [
      { ids: [s.frameId] },
      { ids: [s.frameId], active: true },
      { all: true, workspaceId: s.workspaceId },
    ],
  },
  'frames.restore': { naming: (s) => [{ ids: [s.frameId] }] },
  'frames.reveal': { naming: (s) => [{ id: s.frameId }] },
  'frames.setMain': { naming: (s) => [{ id: s.frameId }] },
  'frames.trash': { naming: (s) => [{ ids: [s.frameId] }] },
  'frames.versions': { naming: (s) => [{ id: s.frameId }] },
  'frames.vote': { naming: (s) => [{ ids: [s.frameId], vote: 'like' }] },
  'folders.cancel': { clean: NOTHING },
  'folders.move': {
    naming: (s) => [
      { kind: 'gallery', to: join(s.folder, 'moved') },
      { kind: 'gallery', from: s.folder, to: String.raw`E:\Gallery2` },
    ],
  },
  'folders.room': { clean: [{ kind: 'models', to: join(tmpdir(), 'folders-room') }] },
  'folders.status': { clean: NOTHING },
  'gallery.move': {
    naming: (s) => [
      { to: join(s.folder, 'moved') },
      { from: s.folder, to: String.raw`E:\Gallery2` },
    ],
  },
  'gallery.room': { clean: [{ to: join(tmpdir(), 'gallery-room') }] },
  'gallery.status': { clean: NOTHING },
  'generate.size': {
    clean: [{ model: 'stub', mode: 'pattern' }],
    naming: (s) => [{ model: 'stub', mode: 'pattern', projectId: s.projectId }],
  },
  'generate.submit': {
    naming: (s) => [
      { ...submission(s.projectId, s.threadId) },
      { ...submission(s.realId, s.threadId) },
      { ...submission(s.realId, s.threadId), refs: [s.frameId] },
    ],
  },
  'generate.more': { naming: (s) => [{ turnId: s.turnId, count: 1 }] },
  'jobs.cancel': { naming: (s) => [{ id: s.jobId }, { turnId: s.turnId }] },
  'jobs.get': { naming: (s) => [{ id: s.jobId }] },
  'jobs.skip': { naming: (s) => [{ id: s.jobId }] },
  'jobs.list': {
    clean: [{}],
    naming: (s) => [{ turnId: s.turnId }, { threadId: s.threadId }],
  },
  'llm.cancel': { naming: (s) => [{ id: s.taskId }] },
  'llm.installed': { clean: NOTHING },
  'llm.server': { clean: NOTHING },
  'loras.list': { clean: [{}] },
  'memory.status': { clean: [{}] },
  'models.files': { clean: NOTHING },
  'models.list': { clean: NOTHING },
  'picks.list': { naming: (s) => [{ projectId: s.projectId }] },
  'postprocess.run': { naming: (s) => [{ frameId: s.frameId, kind: 'cutout' }] },
  'profiles.list': { clean: [{}] },
  'projects.add': {
    naming: (s) => [
      { slug: 'elsewhere', outputRoot: 'C:\\x\\elsewhere', workspaceId: s.workspaceId },
    ],
  },
  'projects.delete': {
    naming: (s) => [
      { id: s.projectId },
      { id: s.projectId, purge: true },
      { id: s.projectId, ifEmpty: true },
    ],
  },
  'projects.contents': { naming: (s) => [{ id: s.projectId }] },
  'projects.list': { clean: NOTHING },
  'projects.order': {
    naming: (s) => [
      { id: s.projectId, pinned: false, to: 'first' },
      { id: s.realId, pinned: false, before: s.projectId },
    ],
  },
  'projects.pin': { naming: (s) => [{ id: s.projectId, pinned: true }] },
  'projects.rename': { naming: (s) => [{ id: s.projectId, name: 'x' }] },
  'projects.undelete': { naming: (s) => [{ id: s.projectId }] },
  'projects.relocate': {
    naming: (s) => [
      { id: s.projectId, outputRoot: 'C:\\x\\elsewhere' },
      { id: s.realId, outputRoot: s.folder },
    ],
  },
  'prompt.correct': {
    naming: (s) => [
      { positive: 'a fox', projectId: s.projectId },
      { positive: 'a fox', pictures: [{ role: 'base', image: s.frameId }] },
    ],
    late: true,
  },
  'prompt.describe': { naming: (s) => [{ frameId: s.frameId }] },
  'prompt.detail': { naming: (s) => [{ frameId: s.frameId, mask: s.frameId }] },
  'queue.pause': { clean: NOTHING },
  'queue.resume': { clean: NOTHING },
  'queue.status': { clean: NOTHING },
  'settings.dataFolderCheck': { clean: [{ path: 'C:\\x' }] },
  'settings.folders': { clean: NOTHING },
  'storage.usage': { clean: NOTHING },
  'settings.prompts': { clean: NOTHING },
  'settings.get': { clean: NOTHING },
  'system.hardware': { clean: NOTHING },
  'system.health': { clean: NOTHING },
  'system.status': { clean: NOTHING },
  'threads.ensure': { naming: (s) => [{ projectId: s.projectId, slug: 'main' }] },
  'threads.get': { naming: (s) => [{ id: s.threadId }] },
  'turns.list': { naming: (s) => [{ projectId: s.projectId }] },
  'turns.post': {
    naming: (s) => [
      { projectId: s.projectId, author: AGENT, message: 'x' },
      { projectId: s.realId, author: AGENT, message: 'x', frameIds: [s.frameId] },
      { projectId: s.realId, author: AGENT, message: 'x', about: s.turnId },
    ],
  },
  'turns.sheet': { naming: (s) => [{ id: s.turnId }, { frameIds: [s.frameId] }] },
  'ui.command': {
    naming: (s) => [
      { command: { kind: 'show', show: { workspace: s.workspaceId } } },
      { command: { kind: 'show', show: { project: s.projectId } } },
      { command: { kind: 'show', show: { select: [s.realFrameId, s.frameId] } } },
      { command: { kind: 'fill', fill: { refs: [s.frameId] } } },
      { command: { kind: 'fill', fill: { from: s.frameId } } },
    ],
  },
  'workspaces.contents': { naming: (s) => [{ id: s.workspaceId }] },
  'workspaces.delete': {
    naming: (s) => [
      { id: s.workspaceId },
      {
        id: s.realWorkspaceId,
        fate: { kind: 'move', into: s.workspaceId, keep: 'one', trash: false },
      },
    ],
  },
  'workspaces.list': { clean: NOTHING },
  'workspaces.order': {
    naming: (s) => [
      { id: s.workspaceId, to: 'first' },
      { id: s.realWorkspaceId, before: s.workspaceId },
    ],
  },
  'workspaces.moveProject': {
    naming: (s) => [
      { projectId: s.projectId, workspaceId: s.realWorkspaceId },
      { projectId: s.realId, workspaceId: s.workspaceId },
    ],
  },
  'workspaces.rename': { naming: (s) => [{ id: s.workspaceId, name: 'x' }] },
  'workspaces.setLook': { naming: (s) => [{ id: s.workspaceId, icon: null }] },
  'workspaces.setStorage': { naming: (s) => [{ id: s.workspaceId, root: null }] },
};

/** The user-only calls (the session's own, the drag file): an agent is refused with `FORBIDDEN` before anything runs. */
export const LEAD_DOORS: Readonly<Record<string, (session: Session) => unknown>> = {
  'anonymous.end': () => ({ discard: true }),
  'anonymous.start': () => undefined,
  'anonymous.status': () => undefined,
  'frames.dragFile': (s) => ({ id: s.frameId }),
};

/** A generation request of the stub into `projectId`'s `threadId`. */
export function submission(projectId: ProjectId, threadId: ThreadId) {
  return {
    projectId,
    threadId,
    model: 'stub',
    mode: 'pattern',
    prompt: `a fox, ${SESSION_MARKER}`,
    profile: 'sketch',
    aspect: '1:1',
    seeds: [1],
  };
}
