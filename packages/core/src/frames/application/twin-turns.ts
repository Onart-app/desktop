import { canonicalJson, DEFAULT_THREAD_SLUG } from '@onart/contracts';

import { discardImported, keptTurn } from './keep-refs.ts';

import type { KeepRefsDeps } from './keep-refs.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { EventBus } from '../../events/index.ts';
import type { IdGen } from '../../system/index.ts';
import type { EnsureThread, TurnRepository } from '../../threads/index.ts';
import type { Frame, Project, Thread, Turn, TurnId } from '@onart/contracts';

/** What the twin turns of a move stand on: the turns, the target's `main` thread, ids, the bus, and what keeping from the session reads. */
export interface TwinEnv {
  readonly base: Pick<KeepRefsDeps, 'frames' | 'assets' | 'files' | 'projects'> & {
    readonly session?: SessionPictures | undefined;
    readonly bus: EventBus;
    readonly ids: IdGen;
  };
  readonly deps: Pick<KeepRefsDeps, 'uploadAsset' | 'warn'> & {
    readonly turns: Pick<TurnRepository, 'findById' | 'insert' | 'listByThread'>;
    /** Makes the target project's `main` thread when it has none yet. */
    readonly ensureThread: EnsureThread;
  };
}

/** A turn without what a twin does not share: its id and its jobs. */
const shapeOf = (turn: Turn): string =>
  canonicalJson(
    Object.fromEntries(Object.entries(turn).filter(([key]) => key !== 'id' && key !== 'jobIds')),
  );

/**
 * The turn a moved frame joins in the target: a copy of its source turn (same kind, request, author, message and time;
 * no jobs) in the target's thread, with `projectId` and `threadId` of the request rewritten to the target (references
 * to frames and assets stay as they are). A turn of the target thread that already has this shape is reused instead —
 * the original on an undo, the earlier twin on a repeated move — so the frames come back under their old head. A frame
 * whose source turn is gone, or whose project was deleted (an orphan), gets an `import` turn of its own time and author.
 */
const twinOf = (
  frame: Frame,
  source: Turn | undefined,
  place: { readonly target: Project; readonly thread: Thread },
  id: TurnId,
): Turn => {
  const { target, thread } = place;
  const where = { projectId: target.id, threadId: thread.id };
  if (source?.kind === 'generate') {
    return {
      ...source,
      ...where,
      id,
      request: { ...source.request, ...where },
      jobIds: [],
    };
  }
  if (source?.kind === 'postprocess') {
    return { ...source, ...where, id, jobIds: [] };
  }
  return {
    kind: 'import',
    id,
    ...where,
    author: source?.author ?? frame.author,
    createdAt: source?.createdAt ?? frame.createdAt,
  };
};

/** What `makeTwins` answers for a frame: its thread and turn in the target, how to announce the turn, how to take back its refs. */
interface TwinTurn {
  readonly thread: Thread;
  readonly turnId: TurnId;
  readonly announce: () => void;
  readonly discard: () => Promise<void>;
}

/**
 * The twin turns of one call, by source turn: chosen on first need (its id fixed, so the sidecar can name it), found
 * again after. A new twin is inserted and announced (`announce`) only when its first frame's files have moved and the
 * frame's row is written, so a move that fails leaves no turn without frames behind.
 */
export const makeTwins = (env: TwinEnv, target: Project) => {
  const { deps, base } = env;
  const made = new Map<
    TurnId,
    { id: TurnId; announce: () => void; discard: () => Promise<void> }
  >();
  let thread: Thread | undefined;
  const threadOf = async (): Promise<Thread> => {
    thread ??= await deps.ensureThread({ projectId: target.id, slug: DEFAULT_THREAD_SLUG });
    return thread;
  };
  const turnFor = async (frame: Frame): Promise<TwinTurn> => {
    const home = await threadOf();
    const known = made.get(frame.turnId);
    if (known !== undefined) {
      return { thread: home, ...known, turnId: known.id };
    }
    const sourceProject = base.projects.findById(frame.projectId);
    const twin = twinOf(
      frame,
      // a frame of a deleted project (an orphan) joins the target as an import of its own
      sourceProject === undefined ? undefined : deps.turns.findById(frame.turnId),
      { target, thread: home },
      base.ids.next('turn'),
    );
    // a frame kept from the anonymous session brings its refs along and names nothing that goes with the session
    const { turn: wanted, imported } =
      base.session?.isSession(sourceProject) === true
        ? await keptTurn({ ...base, session: base.session, ...deps }, target.id, twin)
        : { turn: twin, imported: [] };
    const same = deps.turns.listByThread(home.id).find((turn) => shapeOf(turn) === shapeOf(wanted));
    let pending = same === undefined;
    const announce = (): void => {
      if (pending) {
        deps.turns.insert(wanted);
        pending = false;
        base.bus.publish({ type: 'turn.created', data: wanted });
      }
    };
    const turnId = same?.id ?? wanted.id;
    // a keep that fails before the twin is announced takes back the refs it imported, and the next frame imports them again
    const discard = async (): Promise<void> => {
      if (pending) {
        pending = false;
        made.delete(frame.turnId);
        await discardImported({ ...base, ...deps }, imported);
      }
    };
    const entry = { id: turnId, announce, discard };
    made.set(frame.turnId, entry);
    return { thread: home, turnId, announce, discard };
  };
  return turnFor;
};
