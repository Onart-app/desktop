import { MAX_FRAMES_PER_CALL } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { recordAct } from '../../shared/lib/index.ts';
import { promptHead } from './act-detail.ts';
import { invalidateFrames } from './cache.ts';
import { resubmitOf, sendResubmit } from './resubmit.ts';
import { upscaleWord } from './upscale-size.ts';
import { bringBackVersions, removedOf, trashVersions } from './version-calls.ts';

import type { Resubmit } from './resubmit.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { ActFlip } from '../../shared/lib/index.ts';
import type { RemovedVersion } from './version-calls.ts';
import type {
  Frame,
  FrameId,
  GenerationRequest,
  PostProcessRequest,
  SubmitResult,
  TurnId,
} from '@onart/contracts';
import type { Ref } from 'vue';

/** One submit the user made and what the studio answered: a generation (`generate.submit`) or a procedure (`postprocess.run`). */
export type SubmitPart =
  | { kind: 'generate'; request: GenerationRequest; result: SubmitResult }
  | { kind: 'postprocess'; request: PostProcessRequest; result: SubmitResult };

const words = () => w().web.entities.frame.submit;

/** The names of the acts that submit work, as the history's rows say them (the row adds how many frames when more than one). */
const SUBMIT_WORDS = {
  get generate() {
    return w().common.generation;
  },
  get rerun() {
    return words().rerun;
  },
  get refine() {
    return w().common.detail;
  },
  get upscale() {
    return words().upscale2048;
  },
  get cutout() {
    return w().common.cutout;
  },
  get restore() {
    return w().common.restorer;
  },
  get whiten() {
    return words().whiten;
  },
} as const;

/** What a submit says when the studio bent a setting of its request (a ratio past the model's range, a negative it ignores): the English lines stay in the log. */
export const bentText = (): string => words().bent;

/**
 * What a submit says of the files the engine reads itself while the job runs (`SubmitResult.ownReads`: a «diff» ControlNet or a
 * hypernetwork needs the model when it loads, so memory cannot hold it ahead and its row is not in the window).
 */
/** The toast a submit's answer asks for beyond its jobs: the files the engine reads itself and the bent request, whichever hold; none when it says neither. */
export const submitNoteText = (result: {
  readonly warnings: readonly string[];
  readonly ownReads?: readonly string[] | undefined;
}): string | undefined => {
  const lines = [
    ...(result.ownReads !== undefined && result.ownReads.length > 0
      ? [words().ownReads(result.ownReads)]
      : []),
    ...(result.warnings.length > 0 ? [bentText()] : []),
  ];
  return lines.length === 0 ? undefined : lines.join('. ');
};

/** The act a submit was: a key of {@link SUBMIT_WORDS}. */
export type SubmitKind = keyof typeof SUBMIT_WORDS;

/** The row of a submit: its name, and «: 3 кадри» when the parts asked for more than one frame. Never a prompt. */
export function submitLabel(kind: SubmitKind, parts: readonly SubmitPart[]): string {
  const count = parts.reduce((sum, part) => sum + part.result.jobIds.length, 0);
  const word = submitWord(kind, parts);
  return count > 1 ? `${word}: ${String(count)} ${w().web.shared.lib.plural.frame(count)}` : word;
}

/** The act's name; an upscale to a size he chose says it («Збільшення ×2», «Збільшення до 3000»), the 2048 one keeps its own. */
function submitWord(kind: SubmitKind, parts: readonly SubmitPart[]): string {
  const [first] = parts;
  const size =
    kind === 'upscale' && first?.kind === 'postprocess' ? first.request.upscale : undefined;
  return size === undefined ? SUBMIT_WORDS[kind] : `${w().common.upscale} ${upscaleWord(size)}`;
}

/** The head of the prompt a generation asked for, for the row's tooltip; undefined for a procedure's parts (the history drops it in the anonymous session). */
function submitDetail(parts: readonly SubmitPart[]): string | undefined {
  const part = parts.find((one) => one.kind === 'generate');
  return part === undefined ? undefined : promptHead(part.request.prompt);
}

/** What {@link submitFlips} needs besides the client. */
export interface SubmitFlipsOptions {
  /** The anonymous session: its frames cannot come back from a purge, so an undo only cancels and a redo only resubmits. */
  session: boolean;
  /** Called with the answer of every resubmit a redo makes (a model not in memory is offered there). */
  onResubmit?: (result: SubmitResult) => void;
  /** Called after a flip: the lists and the jobs are asked again. */
  refresh?: () => void;
}

/** A turn the act stands for now, and the cancelled work of a turn that a redo submits again. */
type Turn = Resubmit & { turnId: TurnId };

/**
 * The two sides of a submit's row. Undo cancels what is queued or running in the act's turns and trashes the frames
 * `frames.list({ turnId })` lists, each alone (`versionOnly`), never a frame a job answered from the cache (`cached`: the user's
 * older picture); in the anonymous session it only cancels. Redo brings the trashed frames back and submits the cancelled jobs as a
 * new turn (the same request with the cancelled jobs' seeds), which the next undo cancels in its turn.
 */
export function submitFlips(
  client: StudioClient,
  parts: readonly SubmitPart[],
  options: SubmitFlipsOptions,
): { undo: ActFlip; redo: ActFlip } {
  const turns: Turn[] = parts.map((part) => ({ ...part, turnId: part.result.turnId }));
  // frames a job answered from the cache are older than the act and never its to take
  const kept = new Set<FrameId>(
    parts.flatMap((part) => part.result.cached.map((one) => one.frameId)),
  );
  const cancelled: { turn: Turn; seeds: number[] }[] = [];
  const trashed: RemovedVersion[] = [];

  /** Cancels the jobs of every turn that have not ended; their seeds wait for the redo. */
  async function cancelWork(): Promise<void> {
    for (const turn of turns) {
      const jobs = await client.jobs.list({ turnId: turn.turnId });
      const { cancelled: ids } = await client.jobs.cancel({ turnId: turn.turnId });
      if (ids.length > 0) {
        const seeds = jobs.filter((job) => ids.includes(job.id)).map((job) => job.seed);
        cancelled.push({ turn, seeds });
      }
    }
  }

  /** Puts the finished frames of every turn in the trash, remembering how to bring each back. */
  async function trashFinished(): Promise<void> {
    const mine = new Map<FrameId, Frame>();
    for (const turn of turns) {
      const page = await client.frames.list({ turnId: turn.turnId, limit: MAX_FRAMES_PER_CALL });
      for (const frame of page.items) {
        if (frame.status === 'active' && !kept.has(frame.id)) {
          mine.set(frame.id, frame);
        }
      }
    }
    if (mine.size > 0) {
      await trashVersions(client, [...mine.keys()]);
      trashed.push(...removedOf([...mine.values()]));
    }
  }

  /** Submits the work a cancel took off again, as a new turn each. */
  async function resubmit(): Promise<void> {
    while (cancelled[0] !== undefined) {
      const { turn, seeds } = cancelled[0];
      const again = resubmitOf(turn, seeds);
      if (again !== null) {
        const result = await sendResubmit(client, again, options.onResubmit);
        turns.push({ ...turn, turnId: result.turnId });
        if (turn.kind === 'generate') {
          result.cached.forEach((one) => kept.add(one.frameId));
        }
      }
      cancelled.shift();
    }
  }

  return {
    undo: async () => {
      await cancelWork();
      if (!options.session) {
        await trashFinished();
      }
      options.refresh?.();
    },
    redo: async () => {
      if (trashed.length > 0) {
        await bringBackVersions(client, trashed);
        trashed.length = 0;
      }
      await resubmit();
      options.refresh?.();
    },
  };
}

/**
 * Records the acts that submit work: `record(kind, parts)` adds one row for what `parts` submitted (a rerun of several
 * frames is one row), rolled back by {@link submitFlips}. A submit that queued nothing (every job answered from the cache) has nothing
 * to roll back and adds no row. `anonymous` says the frames cannot come back from a purge; `onResubmit` hears the answers of a redo's submits.
 * Call it in `setup`.
 */
export function useRecordSubmit(options: {
  anonymous: Readonly<Ref<boolean>>;
  onResubmit?: (result: SubmitResult) => void;
}): (kind: SubmitKind, parts: readonly SubmitPart[]) => void {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const refresh = (): void => {
    void invalidateFrames(queryClient, orpc);
    void queryClient.invalidateQueries({ queryKey: orpc.jobs.key() });
  };
  return (kind, parts) => {
    const queued = parts.filter((part) => part.result.jobIds.length > 0);
    if (queued.length === 0) {
      return;
    }
    recordAct({
      label: submitLabel(kind, queued),
      mark: 'generate',
      detail: submitDetail(queued),
      ...submitFlips(client, queued, {
        session: options.anonymous.value,
        refresh,
        ...(options.onResubmit === undefined ? {} : { onResubmit: options.onResubmit }),
      }),
    });
  };
}
