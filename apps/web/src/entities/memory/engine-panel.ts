import { w } from '../../shared/i18n/index.ts';
import {
  engineFlagsFailure,
  errorCode,
  refusalData,
  refusalToast,
} from '../../shared/lib/index.ts';
import { noRoomText, splitByRoom } from './memory-fit.ts';
import { memorySize } from './memory-rows.ts';
import { alertOf, neededKeysOf } from './memory-view.ts';

import type { EngineAbsence, EngineState, ModelMemory } from '@onart/contracts';
import type { DoorState, VersionMark } from '../../shared/lib/index.ts';
import type { IconName } from '../../shared/ui/index.ts';
import type { BlockBar } from './memory-rows.ts';

/** The words of the engine's panel in the memory window, read at use so a switch of language reaches them. */
export const engineWords = () => {
  const words = w().web.entities.memory.engine;
  return {
    title: w().web.entities.memory.engines.diffusion,
    name: 'ComfyUI',
    start: words.start,
    stop: w().common.stop,
    states: {
      stopped: words.stopped,
      starting: words.starting,
      loading: w().web.entities.memory.working,
      ready: w().web.entities.memory.working,
      stopping: words.stopping,
      failed: w().web.entities.memory.state.failed,
    } satisfies Record<EngineState, string>,
    /** What the line says of an engine that is not there, by the status's reason (`engine.absent`; a failed install says so in its own words). */
    absent: {
      'not-installed': words.absent.notInstalled,
      installing: words.absent.installing,
      failed: words.absent.failed,
    } satisfies Record<EngineAbsence, string>,
    /** The refusal of a start after the install failed (the button's tooltip). */
    installFailedRefusal: words.installFailedRefusal,
    /** The refusal of a start while the engine is being installed (the button's tooltip). */
    installingRefusal: w().web.shared.lib.engineWords.engineInstalling,
    /** The refusal of a start while the engine is not installed (a toast and a tooltip). */
    missing: w().web.shared.lib.engineWords.engineMissing,
    /** The refusal of a stop while a job runs, as the toast says it. */
    jobRuns: words.jobRuns,
    /** The backend does not answer: nothing can be asked of it. */
    lost: w().common.noLink,
    /** The foreign files' mark: «+ 6,9GB сторонніх» (the size unknown: «+ сторонні»). */
    foreign: words.foreign,
    foreignUnknown: words.foreignUnknown,
    unnamedPart: words.unnamedPart,
    failedStart: words.failedStart,
    failedStop: words.failedStop,
  } as const;
};

/** What the panel's one button does: starts the engine, or stops it. */
export type EngineAct = 'start' | 'stop';

/** The files the engine holds that the studio did not load: the mark on the line and the names for its tooltip. */
export interface ForeignMark {
  text: string;
  /** The files' names (the file, else the part's name), one per line of the tooltip. */
  tip: string;
}

/** The panel's button: the act, its icon, its tooltip, and the reason it cannot work now (null when it can). */
export interface EngineButton {
  act: EngineAct;
  icon: IconName;
  label: string;
  reason: string | null;
  /** The engine is on its way (the icon breathes while the button is refused). */
  busy: boolean;
}

/** What the panel draws: the block's title and icon, the facts of the line under it, the foreign files' mark, the bar and the buttons. */
export interface EnginePanel {
  title: string;
  icon: IconName;
  /** The engine stopped after an exit that left frames waiting: the icon is the alert, in the danger tone. */
  danger: boolean;
  /** The line's tone: tertiary while the backend does not answer. */
  tone: 'plain' | 'tertiary';
  /** «ComfyUI 0.40.0»: the engine and its version (the button says whether it runs); «не встановлений», «збій» or what ended it when no button tells that. The widget sets it off from the foreign mark by a hairline. */
  facts: string[];
  /** The version's mark, drawn after the line while the line is the engine and its version (no act; the update is in «Локальний рушій»); null otherwise. */
  mark: VersionMark | null;
  foreign: ForeignMark | null;
  /** The tooltip of the first fact after an exit: how many frames wait; null without one. */
  exitTip: string | null;
  /** The second button's label («Потрібне в памʼять», it loads what the waiting frames need); null without one. */
  link: string | null;
  /** Why that second button cannot work (the memory is too short for every part the frames need); null while it can. */
  linkOff: string | null;
  /** The bar under the line: it travels while the engine starts or stops, else only its slot stays. */
  bar: Extract<BlockBar, 'none' | 'travel'>;
  /** The block's whole tooltip (a long press on the phone): the frames that wait and the foreign files' names; empty for none. */
  tip: string;
  /** Null off the PC: a button that can never work there is not drawn (ui-controls), only the facts. */
  button: EngineButton | null;
}

/** What the panel reads besides the memory (the engine's absence is in the memory: `engine.absent`). */
export interface EngineContext {
  /** This device is the PC (`isLoopbackHost`): another device draws the facts and no button, unless `door` is given. */
  pc: boolean;
  /**
   * The door of the right «Рушій» on a device that is not this PC: open, the button works as on the PC; shut, it stays, refused with the door's reason.
   * Absent: a device that is not this PC has no button.
   */
  door?: DoorState | undefined;
  /** The backend did not answer the last poll (the window dims its rows the same way). */
  lost: boolean;
  /** A start or a stop of ours is in flight (the call waits its turn on the lane). */
  calling: EngineAct | null;
  /** The installed ComfyUI version (the environment's, `v0.40.0`), the line's second word; null while it is not known. */
  version: string | null;
  /** What the version wears (the environment's update or latest mark, the one «Локальний рушій» draws); absent or null for none. */
  mark?: VersionMark | null | undefined;
}

const UP: ReadonlySet<EngineState> = new Set<EngineState>(['loading', 'ready']);

/** The state the panel draws: the state of the engine, or the one a call of ours is bringing it to. */
function effectiveState(state: EngineState, calling: EngineAct | null): EngineState {
  if (calling === 'start' && (state === 'stopped' || state === 'failed')) {
    return 'starting';
  }
  return calling === 'stop' && UP.has(state) ? 'stopping' : state;
}

/** The foreign files' mark, or null when the engine holds none. */
function foreignOf(memory: ModelMemory): ForeignMark | null {
  const foreign = memory.parts.filter((part) => part.untracked);
  if (foreign.length === 0) {
    return null;
  }
  const mb = foreign.reduce((sum, part) => sum + (part.sizeMb ?? 0), 0);
  return {
    text:
      mb > 0 ? `+ ${memorySize(mb)} ${engineWords().foreign}` : `+ ${engineWords().foreignUnknown}`,
    tip: foreign
      .map((part) => part.file ?? (part.unnamed === true ? engineWords().unnamedPart : part.name))
      .join('\n'),
  };
}

/**
 * Why there is no engine to start, as the status says it (`engine.absent`: not installed, being installed, the install failed); null while one can
 * start, and while the status is not read. The one reader of the absence: a door that needs the engine asks it.
 */
const engineAbsenceOf = (memory: Pick<ModelMemory, 'engine'> | undefined): EngineAbsence | null =>
  memory?.engine?.absent ?? null;

/**
 * A job holds a part: the studio refuses a stop then (`CONFLICT`). A helper's call does not count, unlike for «Усе з памʼяті»: its part
 * cannot be unloaded, but a stop only waits for the call on the lane. A job that holds no part yet still gets the toast.
 */
const jobHoldsPart = (memory: ModelMemory): boolean =>
  memory.parts.some((part) => part.use?.kind === 'job');

/** The refusal of a start, by the reason there is no engine to start. */
const absentRefusal = (): Readonly<Record<EngineAbsence, string>> => ({
  'not-installed': engineWords().missing,
  installing: engineWords().installingRefusal,
  failed: engineWords().installFailedRefusal,
});

/** The reason the button cannot work in `state`, by its act; null when it can. */
function reasonOf(state: EngineState, memory: ModelMemory, ctx: EngineContext): string | null {
  if (ctx.lost) {
    return engineWords().lost;
  }
  if (state === 'starting') {
    return engineWords().states.starting;
  }
  if (state === 'stopping') {
    return engineWords().states.stopping;
  }
  if (state === 'stopped' || state === 'failed') {
    const absent = engineAbsenceOf(memory);
    return absent === null ? null : absentRefusal()[absent];
  }
  return jobHoldsPart(memory) ? engineWords().jobRuns : null;
}

/** The words an engine keeps on its line when no button tells them: not there («не встановлений» / «встановлюється» / «встановлення не вдалося», whatever it reads) or failed; null for the rest, whose line is the engine and its version. */
function wordOf(state: EngineState, memory: ModelMemory): string | null {
  const absent = state === 'stopped' || state === 'failed' ? engineAbsenceOf(memory) : null;
  if (absent !== null) {
    return engineWords().absent[absent];
  }
  return state === 'failed' ? engineWords().states.failed : null;
}

/** «ComfyUI 0.40.0»: the engine and its installed version, its `v` dropped; the name alone while the version is not known. */
function engineLine(version: string | null): string {
  return version === null
    ? engineWords().name
    : `${engineWords().name} ${version.replace(/^v/i, '')}`;
}

/** «1 кадр чекає», «2 кадри чекають», «5 кадрів чекають»: the frames an engine exit left waiting. */
function waitingWords(waiting: number): string {
  return w().web.entities.memory.engine.waiting(waiting, w().web.shared.lib.plural.frame(waiting));
}

/** An engine that stopped with frames waiting: what ended it, as the line says it, and the count of frames for the tooltip. */
interface ExitNote {
  reason: string;
  tip: string;
}

/** The exit note while the engine stands (stopped or failed) after an exit that left frames waiting; null otherwise. */
function exitOf(memory: ModelMemory, state: EngineState): ExitNote | null {
  const alert = alertOf(memory);
  return alert === null || alert.reason === '' || (state !== 'stopped' && state !== 'failed')
    ? null
    : { reason: alert.reason, tip: waitingWords(alert.waiting) };
}

/**
 * The block's line: what ended the engine, a word for its absence or failure, else the engine and its version (an engine that is up says it
 * by the stop button: its line holds only what it holds); the version's mark stands by the version line only.
 */
function lineOf(
  exit: ExitNote | null,
  state: EngineState,
  memory: ModelMemory,
  ctx: EngineContext,
): Pick<EnginePanel, 'facts' | 'mark'> {
  const word = exit?.reason ?? wordOf(state, memory);
  return word === null
    ? { facts: [engineLine(ctx.version)], mark: ctx.mark ?? null }
    : { facts: [word], mark: null };
}

/** The panel's button for `act` in `state`, or null on a device that has neither the PC nor an open or shut door. */
function buttonOf(
  act: EngineAct,
  state: EngineState,
  memory: ModelMemory,
  ctx: EngineContext,
): EngineButton | null {
  if (!ctx.pc && ctx.door === undefined) {
    return null;
  }
  const held = !ctx.pc && !ctx.door?.open ? (ctx.door?.reason ?? null) : null;
  return {
    act,
    icon: act === 'stop' ? 'stop' : 'play',
    label: act === 'stop' ? engineWords().stop : engineWords().start,
    reason: held ?? reasonOf(state, memory, ctx),
    busy: state === 'starting' || state === 'stopping',
  };
}

/** What an exit adds to the block: the alert icon, the count of waiting frames and the way out, and the tooltip (the count and the foreign files' names). */
const exitFields = (
  exit: ExitNote | null,
  foreign: ForeignMark | null,
  memory: ModelMemory,
): Pick<EnginePanel, 'danger' | 'exitTip' | 'link' | 'linkOff' | 'tip'> => ({
  danger: exit !== null,
  exitTip: exit?.tip ?? null,
  link: exit === null ? null : w().common.neededToMemory,
  linkOff:
    exit !== null && splitByRoom(memory, neededKeysOf(memory)).go.length === 0
      ? noRoomText()
      : null,
  tip: [exit?.tip, foreign?.tip].filter((line) => line !== undefined).join('\n'),
});

/** The block while the backend does not answer: the loss is the line, tertiary; only the button stays (refused). */
const lostPanel = (button: EngineButton | null): EnginePanel => ({
  title: engineWords().title,
  icon: 'server',
  danger: false,
  tone: 'tertiary',
  facts: [w().common.backendLost],
  mark: null,
  foreign: null,
  exitTip: null,
  link: null,
  linkOff: null,
  bar: 'none',
  tip: '',
  button,
});

/**
 * The engine's block at the top of the memory window: «Рушій», its line (the engine and its version; no memory figures: the top
 * bar and the rows say them) and one button, play or stop, in every state: starting and stopping show the act in progress refused (and the bar travels),
 * a stopped or failed engine offers play (refused while the status says why it cannot: not installed, being installed or the install failed, `engine.absent`), an engine that is up offers stop;
 * an engine that is up while a job runs shows stop refused (the reason is its tooltip; the toast stays for a race); another device sees the
 * facts and no button. After an exit that left frames waiting the line says what ended it, the icon is the alert and the second
 * button loads what the frames need; the count of frames is the tooltip. A backend that does not answer is the line, tertiary. The files the engine holds that the studio did not load are the
 * line's mark, not rows.
 */
export function enginePanelOf(memory: ModelMemory, ctx: EngineContext): EnginePanel {
  const state = effectiveState(memory.engine?.state ?? 'stopped', ctx.calling);
  const act: EngineAct = UP.has(state) || state === 'stopping' ? 'stop' : 'start';
  const button = buttonOf(act, state, memory, ctx);
  if (ctx.lost) {
    return lostPanel(button);
  }
  const exit = exitOf(memory, state);
  const foreign = foreignOf(memory);
  return {
    title: engineWords().title,
    icon: 'server',
    tone: 'plain',
    ...lineOf(exit, state, memory, ctx),
    foreign,
    ...exitFields(exit, foreign, memory),
    bar: state === 'starting' || state === 'stopping' ? 'travel' : 'none',
    button,
  };
}

/** The toast of a refused start or stop, from the studio's code (never its English line). */
export function engineRefusalWord(act: EngineAct, error: unknown): string {
  const code = errorCode(error);
  if (code === 'CONFLICT') {
    return engineWords().jobRuns;
  }
  if (code === 'ENGINE_UNAVAILABLE') {
    const flags = engineFlagsFailure(refusalData(error));
    return flags === null ? engineWords().missing : flags.charAt(0).toUpperCase() + flags.slice(1);
  }
  return act === 'start' ? engineWords().failedStart : engineWords().failedStop;
}

/** {@link engineRefusalWord} as a toast: a job that runs only answers the press, any other refusal is a failure. */
export function engineRefusalToast(act: EngineAct, error: unknown) {
  return refusalToast(
    errorCode(error) === 'CONFLICT' ? engineWords().jobRuns : null,
    engineRefusalWord(act, error),
  );
}
