import { w } from '../../shared/i18n/index.ts';
import { framesOf, queueHasWork } from '@onart/contracts';

import { helperPausedWord } from '../../entities/frame/index.ts';
import { pressedIcon } from '../../shared/ui/index.ts';

import type { LlmTask, QueueStatus } from '@onart/contracts';
import type { IconName } from '../../shared/ui/index.ts';

// The queue's words: the sheet's head and the pill's tooltip; the pill itself is an icon and a number (`queuePill`).
// The engine's, the install's and the memory's words are `c-memory-status/memory-labels.ts`.

/** What the top bar's queue pill draws. */
export interface QueuePill {
  /** The frames in the queue (the one running and those waiting), or null when none: the number is not drawn then. */
  count: number | null;
  /** The icon is white: frames are in the queue, or the local LLM has a call in it; else it is dimmed. */
  lit: boolean;
}

/**
 * The queue pill's icon and number: the count of frames queued for generation (the running one and every waiting one: in line, for the
 * GPU, for a model — the same frames the queue window lists), no number and a dimmed icon when none; a call to the local LLM alone lights the icon without a number (its row is in the sheet).
 */
export function queuePill(queue: QueueStatus): QueuePill {
  const frames =
    queue.queued + queue.waitingGpu + queue.waitingModel + (queue.running === null ? 0 : 1);
  return { count: frames > 0 ? frames : null, lit: frames > 0 || queue.llm.length > 0 };
}

/** The pill's state word for a queue inside a spell: «Генерація», «На паузі», «Чекає модель», «Чекає GPU», «У черзі». */
function spellWord(queue: QueueStatus): string {
  if (queue.paused) {
    return w().web.widgets.cTopBar.queue.paused;
  }
  if (queue.running !== null) {
    return w().common.generation;
  }
  if (queue.waitingModel > 0) {
    return w().web.widgets.cTopBar.queue.waitingModel;
  }
  return queue.waitingGpu > 0
    ? w().web.widgets.cTopBar.queue.waitingGpu
    : w().web.widgets.cTopBar.queue.waiting;
}
/** What the queue says when nothing runs, waits or calls the helper: the pill's word and the window's empty line (its state line then says nothing, so it is said once). */
export const queueEmptyWord = (): string => w().web.widgets.cTopBar.queue.empty;

/**
 * The pill's words, split for its fixed-width count: inside a spell the state word and «done / frames» (the frames that
 * are done, of those not cancelled, so the count reads «7 / 24»); outside one (every job enters a spell, so nothing is live) a
 * paused queue or an empty one (`count` null). Without `counts` it is the state alone, no number: the queue window says each number
 * once, in its own lines.
 */
function queueWords(queue: QueueStatus, counts: boolean): { word: string; count: string | null } {
  const { spell } = queue;
  if (spell !== null) {
    return {
      word: spellWord(queue),
      count: counts ? `${String(spell.done)} / ${String(framesOf(spell))}` : null,
    };
  }
  if (queue.paused) {
    return { word: w().web.widgets.cTopBar.queue.pausedQueue, count: null };
  }
  return { word: llmNote(queue) === null ? queueEmptyWord() : '', count: null };
}

/**
 * The state word of a call to the local LLM, the popover row's second line: «у черзі» while it waits
 * (the word the frames under it use, for they wait for the same lane), «пише промт» while it runs («читає кадр»
 * for «Промт із зображення», «запускає модель» for the user's change of the studio-run model), «завершує»
 * during the cool-down after its answer.
 */
export function llmStateWord(task: Pick<LlmTask, 'kind' | 'state'>): string {
  if (task.state === 'waiting') {
    return w().web.entities.frame.job.state.queued;
  }
  if (task.state === 'releasing') {
    return w().web.widgets.cTopBar.llm.releasing;
  }
  if (task.kind === 'load') {
    return w().web.widgets.cTopBar.llm.loading;
  }
  return task.kind === 'describe'
    ? w().web.widgets.cTopBar.llm.describing
    : w().web.entities.memory.row.writes;
}

/**
 * The status line's word about the local LLM: ✦ is drawn before it. «пише промт» (or «читає кадр») while a call
 * runs, «чекає GPU» while calls only wait for the frame that runs; null with none, and during the cool-down
 * (nothing is being written any more, and the popover's row says «завершує»).
 */
export function llmNote(queue: QueueStatus): string | null {
  const running = queue.llm.find((task) => task.state === 'running');
  if (running !== undefined) {
    return llmStateWord(running);
  }
  if (!queue.llm.some((task) => task.state === 'waiting')) {
    return null;
  }
  return queue.paused ? helperPausedWord() : w().web.entities.frame.job.state.waitingGpu;
}

/** The queue at a glance in words: the state and, inside a spell, the count (`queueWords`); `counts` false leaves every number out. */
export function queueLabel(queue: QueueStatus, counts = true): string {
  const { word, count } = queueWords(queue, counts);
  return count === null ? word : `${word} | ${count}`;
}

/**
 * The queue's state in the words of the pill: `queueLabel`; with only a call to the local LLM running (the pill's lead
 * note, `queueLabel` is empty then) that note with a capital, «Пише промт». The pill's tooltip says it with its numbers; the queue
 * window's body says it with `counts` false: its «Усього» line and «Далі» head carry the numbers.
 */
export function queueHeadWord(queue: QueueStatus, counts = true): string {
  const label = queueLabel(queue, counts);
  if (label !== '') {
    return label;
  }
  const note = llmNote(queue) ?? '';
  return `${note.charAt(0).toUpperCase()}${note.slice(1)}`;
}

/**
 * The queue's own icon by its state: paused first, then at work (a frame running or waiting, or a call to the local LLM), else the rest
 * state; the filled drawing of the same glyph while the queue's window is `open`.
 */
export function queueIcon(queue: QueueStatus | undefined, open: boolean): IconName {
  let icon: IconName = 'queue-idle';
  if (queue?.paused === true) {
    icon = 'queue-paused';
  } else if (queue !== undefined && queueHasWork(queue)) {
    icon = 'queue-running';
  }
  return open ? pressedIcon(icon) : icon;
}
