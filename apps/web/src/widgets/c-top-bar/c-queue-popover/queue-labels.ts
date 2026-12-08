import { w } from '../../../shared/i18n/index.ts';
import { framesOf, MAX_SEEDS_PER_REQUEST, progressFraction, spellFraction } from '@onart/contracts';

import { formatMinutes, formatSeconds } from '../../../shared/lib/index.ts';
import {
  authorLabel,
  jobLine,
  jobStateLabel,
  postprocessName,
  skipOffered,
} from '../../../entities/frame/index.ts';
import { estimateWord } from '../../../entities/cloud/index.ts';
import { failedWordOf } from '../../../entities/memory/index.ts';
import { llmStateWord } from '../labels.ts';

import type { JobWordContext } from '../../../entities/frame/index.ts';
import type { JobRow, LlmRow, QueueRow } from './queue-model.ts';
import type {
  FrameId,
  Job,
  JobId,
  LlmTask,
  LlmTaskId,
  ModelMemory,
  ProjectId,
  QueueSpell,
  QueueTurnProgress,
  Side,
  SideWork,
  TurnId,
} from '@onart/contracts';

/** The word of a job that waits for a model that is not held (in the language now): the queue draws it as a link that opens the memory window. */
export const waitsForModel = (): string => w().web.entities.frame.job.state.waitingModel;

/** What the words of a row depend on besides the job. */
export interface RowContext extends Omit<JobWordContext, 'failure'> {
  /** The model memory: a row of a job that waits for a part whose load failed says the memory window's word for it. */
  memory?: ModelMemory | undefined;
  /** The project on screen; a row of another project names its own. */
  openProjectId: ProjectId | null;
  /** A project's name; undefined while the list loads. */
  projectName: (id: ProjectId) => string | undefined;
  /** A model's name; the id itself while the model list is unknown. */
  modelName: (id: string) => string;
  /** The time now in ms: the seconds an LLM call has been running (a 1 s ticker while the popover is open). */
  nowMs: number;
  /** The event stream is lost: what is shown may be stale, so an LLM call's seconds are left out. */
  frozen: boolean;
  /** A turn's progress inside the queue's spell, absent while none is known: the count then reads «×N». */
  turn?: (turnId: TurnId) => QueueTurnProgress | undefined;
}

/** How a row's bar fills: a fraction of the steps, or a segment that travels (an LLM call does not say how far it is). */
export type RowBar = { fraction: number } | 'indeterminate';

/** The frames of a generate request as its row's stepper counts them: «made/total» with − and + between `min` and `max`. */
export interface RowCount {
  /** The frames of the request already made. */
  made: number;
  /** The request's frames: what − and + change. */
  total: number;
  /** The least total: the made frames plus every frame that cannot be taken off (the running one), never below `made`. */
  min: number;
  /** The most frames one request holds. */
  max: number;
}

/** What a queue row shows, in words. */
export interface RowView {
  key: string;
  kind: 'job' | 'llm' | 'download' | 'side';
  scope: QueueRow['scope'];
  /** The live jobs of the row's request, the one in front first (in «Зараз» the running one): its stepper takes frames off their end; none for an LLM call. */
  jobIds: JobId[];
  /** The LLM call its × takes off; set on an LLM row only. */
  llmTaskId?: LlmTaskId;
  turnId: TurnId | null;
  /** The row's mark in its trailing meta, before the count: the terminal for a request from the CLI (an agent's job or LLM call), none for the user. */
  icon: 'terminal' | null;
  /** Who sent it, for the terminal's tooltip («Агент CLI»); empty for the user, who is never written. */
  authorHint: string;
  /** The mark of the row's kind before `text`: ✦ for a call to the local LLM, the diffusion mark for a request that draws, the other side's mark for its opaque row; none where the row hangs a thumbnail. */
  whatIcon: 'prompt-correct' | 'model-diffusion' | 'incognito' | 'project' | null;
  /** The first prompt line, a procedure's name, the model, or an LLM call's label. */
  text: string;
  /** The full text for the hover title. */
  title: string;
  /** The right meta: the project's name when it is not the open one, then «×N» for a turn of several live jobs (a row with a `count` leaves it to the stepper); for an LLM call the seconds. */
  meta: string[];
  /** The row's frames stepper: set on the one row of a generate request inside a spell, in «Зараз» or «Далі». Absent on every other row. */
  count?: RowCount;
  /** The second line: where the job stands. Empty on a «Далі» row, which is one line: the right meta carries the counts. */
  state: string;
  /** The row is a group that unfolds into its `children` (a model's files): which way it stands, or null for a row that does not unfold. */
  fold: 'open' | 'shut' | null;
  /** The rows an open group unfolds into, drawn under it; empty when shut and on every other row. */
  children: RowView[];
  /** The bar under the state line; null when there is none. */
  bar: RowBar | null;
  /** The × is there: false while an LLM call only cools down. */
  cancellable: boolean;
  /** The accessible name and tooltip of the row's ×. */
  cancelLabel: string;
  /** The running job's frame can be ended early now (`skipOffered`): the skip button stands before the ×. Absent on every other row. */
  skip?: true;
  /** The frame a post-processing row works on: its thumbnail hangs in the left padding where ✦ would; null for every other row. */
  thumb: FrameId | null;
  /** The label of the row's retry button, where the × stands: a download that failed and can be queued again. Absent on every other row. */
  retry?: string;
  /** The row's second button, after the retry: «Прибрати» (a failure leaves the list) or «Видалити» (a leftover's `.part` goes). Absent on every other row. */
  remove?: { label: string; icon: 'close' | 'trash' };
}

/** Whole seconds an LLM call has been running, never negative, as the row writes them: `12s`. */
export function llmSeconds(task: Pick<LlmTask, 'startedAt'>, nowMs: number): string | null {
  if (task.startedAt === undefined) {
    return null;
  }
  const seconds = Math.max(0, Math.floor((nowMs - Date.parse(task.startedAt)) / 1000));
  return formatSeconds(seconds);
}

/**
 * The words of an LLM call by its kind. A prompt or describe call's label is its kind's code word (the studio never sends what
 * the user wrote), so its row always reads these words; a load names its model, and reads them only when it names none.
 */
const llmKindWords = (): Readonly<Record<LlmTask['kind'], string>> => ({
  prompt: w().web.widgets.cTopBar.queue.promptCall,
  describe: w().web.shared.ui.frame,
  load: w().web.entities.modelFiles.roles.diffusion,
});

/**
 * Words for an LLM call's row: the terminal first when an agent sent it (as any row), ✦ before the label
 * as the «what», the seconds on the right, the state word, the traveling bar.
 */
function describeLlmRow(row: LlmRow, context: RowContext): RowView {
  const { task } = row;
  const running = task.state === 'running';
  const seconds = running && !context.frozen ? llmSeconds(task, context.nowMs) : null;
  const text = task.kind === 'load' && task.label !== '' ? task.label : llmKindWords()[task.kind];
  const author = task.author === 'agent' ? authorLabel('agent:cli') : authorLabel('user');
  return {
    key: row.key,
    kind: 'llm',
    scope: row.scope,
    jobIds: [],
    llmTaskId: task.id,
    turnId: null,
    icon: author.agent ? 'terminal' : null,
    authorHint: author.agent ? author.hint : '',
    whatIcon: 'prompt-correct',
    text,
    title: text,
    meta: seconds === null ? [] : [seconds],
    state: row.scope === 'next' ? '' : llmStateWord(task),
    fold: null,
    children: [],
    bar: running ? 'indeterminate' : null,
    cancellable: task.state !== 'releasing',
    cancelLabel: w().web.widgets.cTopBar.queue.cancelRequest,
    thumb: null,
  };
}

/** What a job's row says it is: its procedure, the turn's first prompt line, or its model when the turn has no prompt line. */
function jobText(row: JobRow, context: RowContext): string {
  return jobLine(row.job, row.prompt, context.modelName);
}

/** The turn's live jobs as the row writes them: «×5», and nothing for one (the slot stays, so the column lines up). */
function countWord(count: number): string[] {
  return count > 1 ? [`×${String(count)}`] : [];
}

/** The job's state line: `jobStateLabel` with the memory window's word for a part it waits for whose load failed. */
function stateOf(job: Job, context: RowContext): string {
  const keys = job.waitingFor?.kind === 'model' ? job.waitingFor.keys : undefined;
  return jobStateLabel(job, { ...context, failure: failedWordOf(context.memory, keys) });
}

/**
 * The word a waiting job says why it waits, in a «Далі» row's meta: «чекає GPU», «чекає модель» or «модель завантажується»
 * (the tile's words, `jobStateLabel`); a job that simply waits its turn says nothing («у черзі» is what the window is). The pause is the head's to
 * say, so it is not asked for here.
 */
function waitWord(job: Job, context: RowContext): string[] {
  if (job.state === 'waiting_model') {
    return [stateOf(job, { ...context, paused: false })];
  }
  return job.state === 'waiting_gpu' ? [w().web.entities.frame.job.state.waitingGpu] : [];
}

/**
 * The frames stepper of a generate request's row, the one row its turn has: «Зараз» or «Далі». − stops at the frames that cannot be
 * taken off, the made ones and the running one (with nothing waiting, − is disabled). Only a turn the spell knows has one; a
 * post-processing run has none.
 */
function countOf(row: JobRow, turn: QueueTurnProgress | undefined): RowCount | undefined {
  if (turn === undefined || postprocessName(row.job.mode) !== undefined) {
    return undefined;
  }
  const total = framesOf(turn);
  // the «Зараз» row's first job runs: only the rest wait
  const waiting = row.jobIds.length - (row.scope === 'now' ? 1 : 0);
  return {
    made: turn.done,
    total,
    min: Math.max(turn.done, total - waiting),
    max: MAX_SEEDS_PER_REQUEST,
  };
}

/**
 * A job's right meta: the project's name when it is not the open one, then the turn's count — «done / frames» and its
 * errors while a spell has the turn, else the live jobs («×N»); a «Далі» row inside a spell
 * ends with what its turn waits for («3 / 8 | 1 помилка | чекає GPU»). The frames are those not cancelled, as the bar counts.
 * A row that carries the stepper (`stepped`) leaves the count to it.
 */
function jobMeta(row: JobRow, context: RowContext, stepped: boolean): string[] {
  const project =
    row.job.projectId === context.openProjectId
      ? undefined
      : context.projectName(row.job.projectId);
  const turn = context.turn?.(row.turnId);
  if (turn === undefined) {
    return [
      ...(project === undefined ? [] : [project]),
      ...countWord(row.count),
      ...estimateMeta(row),
    ];
  }
  return [
    ...(project === undefined ? [] : [project]),
    ...(stepped ? [] : [`${String(turn.done)} / ${String(framesOf(turn))}`]),
    ...(turn.failed > 0 ? [w().web.widgets.cTopBar.queue.errors(turn.failed)] : []),
    ...(row.scope === 'next' ? waitWord(row.job, context) : []),
    ...estimateMeta(row),
  ];
}

/** What a remote job's row says it will cost: the estimate its job holds from the submit times the frames the row stands for, «≈ $0.075». */
function estimateMeta(row: JobRow): string[] {
  return row.job.estimate === undefined ? [] : [estimateWord(row.job.estimate, row.jobIds.length)];
}

/** The hover text of a job row: a post-process row names only its procedure, so the title adds the prompt of the frame it works on. */
function hoverText(row: JobRow, text: string): string {
  return postprocessName(row.job.mode) !== undefined && row.prompt !== null && row.prompt !== ''
    ? `${text} — ${row.prompt}`
    : text;
}

/** The frame a job works on (a procedure, an edit of a region), for its row's thumbnail; null for a job that makes a frame from nothing but its prompt. */
function thumbOf(job: Job): FrameId | null {
  return job.sourceFrameId ?? null;
}

/** The row's `count` when it carries the frames stepper; nothing otherwise. */
const countMark = (count: RowCount | undefined): Pick<RowView, 'count'> =>
  count === undefined ? {} : { count };

/** The row's `skip` while it is the running job's and its frame can be ended early now; nothing otherwise. */
function skipMark(job: Job, running: boolean): Pick<RowView, 'skip'> {
  return running && skipOffered(job) ? { skip: true } : {};
}

/** Words for a job's row: the terminal when an agent asked, what for, the right meta, the state word and the bar. */
function describeJobRow(row: JobRow, context: RowContext): RowView {
  const { job } = row;
  const running = row.scope === 'now';
  const author = authorLabel(job.author);
  const fraction = running ? progressFraction(job) : null;
  const text = jobText(row, context);
  const full = hoverText(row, text);
  const state = stateOf(job, context);
  // a waiting row is one line: «у черзі» and «пауза» are said once by the section head, any other word rides the hover title
  const generic =
    state === w().web.entities.frame.job.state.queued ||
    state === w().web.entities.frame.job.state.paused;
  const count = countOf(row, context.turn?.(row.turnId));
  return {
    key: row.key,
    kind: 'job',
    scope: row.scope,
    jobIds: row.jobIds,
    turnId: row.turnId,
    icon: author.agent ? 'terminal' : null,
    authorHint: author.agent ? author.hint : '',
    // a request that makes a frame from its prompt wears the diffusion mark; one that works on a frame wears that frame's thumbnail instead
    whatIcon: thumbOf(job) === null ? 'model-diffusion' : null,
    text,
    title: running || generic ? full : `${full} — ${state}`,
    meta: jobMeta(row, context, count !== undefined),
    ...countMark(count),
    state: running ? state : '',
    fold: null,
    children: [],
    bar: fraction === null ? null : { fraction },
    cancellable: true,
    // the row is the whole request in either list: its × takes off every live frame of it
    cancelLabel: w().web.widgets.cTopBar.queue.cancelRequest,
    ...skipMark(job, running),
    thumb: thumbOf(job),
  };
}

/**
 * The most segments the whole queue's line is cut into: a segment per frame while the spell counts no more than this, else a segment
 * per request. 40 keeps each segment above 6 px on the phone's 358 px line, the narrowest the studio draws.
 */
export const SPELL_SEGMENTS_MAX = 40;

/** The request in work, whose running frame's step fills its part of the line: the fraction (0..1) and the turn it belongs to. */
export interface SpellRunning {
  fraction: number;
  turnId: TurnId | null;
}

const clampFraction = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * How full each segment of the whole queue's line is (0..1), left to right: one per frame the count counts (the ended ones full, the running
 * one at its step, the rest empty) while there are at most `SPELL_SEGMENTS_MAX`, else one per request that has frames, at its share.
 */
function spellSegments(
  spell: QueueSpell,
  turns: readonly QueueTurnProgress[],
  running: SpellRunning,
): number[] {
  const frames = framesOf(spell);
  if (frames > 0 && frames <= SPELL_SEGMENTS_MAX) {
    const ended = Math.min(frames, spell.done + spell.failed);
    return Array.from({ length: frames }, (_, at) =>
      at < ended ? 1 : at === ended ? clampFraction(running.fraction) : 0,
    );
  }
  return turns
    .filter((turn) => framesOf(turn) > 0)
    .map((turn) => {
      const live = turn.turnId === running.turnId ? running.fraction : 0;
      return clampFraction((turn.done + turn.failed + live) / framesOf(turn));
    });
}

/** The minutes an estimate says, from the spell's pace: «≈ 3m», only after two frames are done; null before. */
function spellEta(spell: QueueSpell, nowMs: number): string | null {
  const remaining = spell.total - spell.cancelled - spell.done - spell.failed;
  if (spell.done < 2 || remaining <= 0) {
    return null;
  }
  const elapsedMs = Math.max(0, nowMs - Date.parse(spell.startedAt));
  const minutes = Math.max(1, Math.round(((elapsedMs / spell.done) * remaining) / 60_000));
  return `≈ ${formatMinutes(minutes)}`;
}

/**
 * The top block's «Усього» line: its parts, «Усього 7 з 24» (no word for what is counted: the queue holds any work) and «2 помилки» (the drawer sets
 * a vertical hairline between them), the bar's fraction, its segments (`spellSegments`) and the estimate «≈ 3m», which stands opposite the count. The
 * frames are those not cancelled, as the pill's count. With one request in the spell (`turns` holds one or none) its frames are that request's own
 * row's, so the line has no parts or segments and is not drawn; the estimate stays.
 */
export function spellSummary(
  spell: QueueSpell,
  nowMs: number,
  running: SpellRunning,
  turns: readonly QueueTurnProgress[],
): { parts: string[]; bar: number; segments: number[]; eta: string | null } {
  const several = turns.length > 1;
  return {
    parts: several
      ? [
          w().web.widgets.cTopBar.queue.total({ done: spell.done, frames: framesOf(spell) }),
          ...(spell.failed > 0 ? [w().web.widgets.cTopBar.queue.errors(spell.failed)] : []),
        ]
      : [],
    bar: spellFraction(spell, running.fraction),
    segments: several ? spellSegments(spell, turns, running) : [],
    eta: spellEta(spell, nowMs),
  };
}

/**
 * Words for a row of the popover. A job reads as its turn's first prompt line (the studio names it), else as its model; a
 * post-processing turn as its procedure; an LLM call with ✦ before its label.
 */
export function describeRow(row: QueueRow, context: RowContext): RowView {
  return row.kind === 'llm' ? describeLlmRow(row, context) : describeJobRow(row, context);
}

/** The mark of each side on the opaque row that stands for it: the session's mask, a normal workspace's folder. */
const SIDE_ICONS: Readonly<Record<Side, 'incognito' | 'project'>> = {
  session: 'incognito',
  normal: 'project',
};

/**
 * The other side's work as one opaque row: its side's name and mark, how many items it holds and, while a job of it runs, its
 * progress; never what the items are. The row cannot be cancelled, pressed or opened. `side` is the other side, the one the row stands for.
 */
export function describeSideRow(work: SideWork, side: Side): RowView {
  const name = w().common.sideNames[side];
  return {
    key: `side-${side}`,
    kind: 'side',
    scope: work.running ? 'now' : 'next',
    jobIds: [],
    turnId: null,
    icon: null,
    authorHint: '',
    whatIcon: SIDE_ICONS[side],
    text: name,
    title: name,
    meta: countWord(work.items),
    state: '',
    fold: null,
    children: [],
    bar:
      work.progress === null
        ? work.running
          ? 'indeterminate'
          : null
        : { fraction: work.progress },
    cancellable: false,
    cancelLabel: '',
    thumb: null,
  };
}
