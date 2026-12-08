import { f, w } from '../../shared/i18n/index.ts';
import { formatGb, formatMb, formatSeconds, otherSideName } from '../../shared/lib/index.ts';
import { failureLink, failureWord } from './memory-failure.ts';
import { fixedRefusalOf } from './memory-fit.ts';
import { iconOfRole } from './role-look.ts';
import { nameOf } from './row-names.ts';
import { actionOf, NO_ACTION, PLACE_ICONS, placeNow } from './row-place.ts';

import type { FailureLink } from './memory-failure.ts';
import type { RowAction } from './row-place.ts';
import type {
  MemoryCause,
  MemoryCauseKind,
  MemoryPart,
  MemoryPartKey,
  MemoryRole,
} from '@onart/contracts';
import type { IconName } from '../../shared/ui/index.ts';

/** A size as the window reads it: «6,9GB» from one GB up, «67MB» below (ui-controls, one format per quantity). */
export function memorySize(mb: number): string {
  if (mb < 1024) {
    return formatMb(mb * 1024 ** 2);
  }
  return formatGb(mb * 1024 ** 2);
}

/** Whole seconds from a timestamp to `now` (never negative): a load's clock on its line («8s»). */
function secondsSince(iso: string, now: number): number {
  return Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
}

/** The clock of a timestamp as the tooltip reads it: `14:02`. */
export function clockOf(iso: string): string {
  return f().clock(new Date(iso).getTime());
}

/** The words of a cause in a row's tooltip; null for a cause the tooltip leaves unnamed. */
export const causeNames = (): Readonly<Record<MemoryCauseKind, string | null>> => {
  const words = w().web.entities.memory.row.causes;
  return {
    user: null,
    agent: null,
    auto: words.auto,
    job: null,
    room: words.room,
    pressure: words.pressure,
    idle: words.idle,
    recovery: words.recovery,
    'engine-exit': w().web.entities.memory.failure.engine,
    studio: null,
    settings: words.settings,
    restore: words.restore,
    switch: words.switch,
    pause: words.pause,
  };
};

const words = () => w().web.entities.memory;

/** The tone of a row's state word: plain, tertiary (waiting, an idle or a stale line), busy (a move runs), danger (a failure). */
export type RowTone = 'plain' | 'tertiary' | 'busy' | 'danger';

/** One weight of a part held in parts: its text and what the tooltip says about it. */
export interface SplitPart {
  /** «11GB». */
  text: string;
  /** «У VRAM — 11GB». */
  tip: string;
  /** Where this weight sits: the registry's card or memory-module icon, drawn right before the number. */
  icon: IconName;
}

/** One row of the memory window: line 1 is the name and the control; line 2 the size, the place word and the figures. */
export interface PartRow {
  /** The row's first part: the row's identity (its test id, its focus). */
  key: MemoryPartKey;
  /** Every part the row stands for (a model with two diffusion files is one row): what its acts take. */
  keys: MemoryPartKey[];
  name: string;
  icon: IconName;
  tone: RowTone;
  /** Line 2's first part: the size, «6,8GB» (empty on a row that says its own figures). */
  lead: string[];
  /** A part held in two places writes its two weights in the size's place, «11GB | 4GB», each with a tooltip (`splitOf`); empty otherwise. */
  split: SplitPart[];
  /** Line 2's place or state word: «у VRAM», «працює»; empty with a part out of memory (the hover icon says it). */
  word: string;
  /** Line 2's figures after the word. */
  figures: string[];
  /** The cause and the clock of the last change: not drawn on the line, the tooltip says it. */
  tail: string[];
  /** Facts the line leaves out and the tooltip holds (the numbers of a refused load, how the parked helper comes back), one tooltip line each. */
  more: string[];
  /** Where the part sits, as the icon drawn right before its size (the card for VRAM, the memory module for RAM); null for a part not in memory or held in parts (`split` carries its own). */
  place: IconName | null;
  /** The load's share, 0–1, under the row; null without a figure. */
  progress: number | null;
  /** A load without a figure: the bar runs indeterminate. */
  indeterminate: boolean;
  /** The row's buttons: the place, the memory act and a stale helper's restart. */
  action: RowAction;
  /** A failed row's way out beside the cause: the settings part that holds the files («Моделі», «Асистент»); null on every other row. */
  link: FailureLink | null;
}

/** The fields every row carries whatever its state: the key, the name, the role's icon. */
function baseOf(part: MemoryPart, name: string): PartRow {
  return {
    key: part.key,
    keys: [part.key],
    name,
    icon: iconOfRole(part.role),
    tone: 'plain',
    lead: [],
    split: [],
    word: '',
    figures: [],
    tail: [],
    more: [],
    place: null,
    progress: null,
    indeterminate: false,
    action: NO_ACTION,
    link: null,
  };
}

/** The tertiary words of a cause the tooltip names, with no clock: a move under way (a time of it means nothing). */
function causeWords(cause: MemoryCause | undefined): string[] {
  const word = cause === undefined ? null : causeNames()[cause.kind];
  return word === null ? [] : [word];
}

/** The tertiary words of a cause: its word, when the tooltip names it, and the clock of the change. */
function causeTail(cause: MemoryCause | undefined): string[] {
  return cause === undefined ? [] : [...causeWords(cause), clockOf(cause.at)];
}

/** The tertiary words of an absent part's cause: its word and the clock when the tooltip names the cause; a click or a job names none, so no bare time stands there. */
function absentCauseTail(cause: MemoryCause | undefined): string[] {
  return cause === undefined || causeNames()[cause.kind] === null ? [] : causeTail(cause);
}

/** «не обрана» after the place word: a part in memory that no chosen model names sits in its type's group. */
function unchosenFigures(part: MemoryPart): string[] {
  return part.chosen ? [] : [words().row.unchosen];
}

/** «потрібна для черги» after the size: waiting frames need this part and it is not in memory (the queue's own popover has the way out). */
function neededFigures(part: MemoryPart): string[] {
  return part.neededBy > 0 ? [words().row.neededByQueue] : [];
}

/** The size a part is read at, in MB: its own, else what it holds in VRAM, else in RAM; null when nothing measured it. The row and the engine's panel read it alike. */
const partMb = (part: MemoryPart): number | null => part.sizeMb ?? part.vramMb ?? part.ramMb;

/** The size of a part on its row, «≈» when the engine did not measure it; a held part with none falls back to what it holds. */
function sizeOf(part: MemoryPart): string[] {
  const mb = partMb(part);
  if (mb === null) {
    return [];
  }
  return [`${part.sizeFrom === 'estimate' ? '≈ ' : ''}${memorySize(mb)}`];
}

/** A row whose part is not in memory: its size alone (the hover icon says it is out), the parked helper's words, or the room it lacks. */
function absentRow(part: MemoryPart, name: string): PartRow {
  const base = baseOf(part, name);
  const room = part.room;
  if (part.parked) {
    return {
      ...base,
      tone: 'tertiary',
      word: words().row.outOfMemory,
      more: [words().row.returnsWithCall],
      tail: absentCauseTail(part.cause),
      action: actionOf(part),
    };
  }
  if (room === undefined) {
    return {
      ...base,
      tone: 'tertiary',
      lead: sizeOf(part),
      figures: [...neededFigures(part), ...unchosenFigures(part)],
      tail: absentCauseTail(part.cause),
      action: actionOf(part),
    };
  }
  // a fixed place that did not hold the part says so in its own words (the table's sentence, in the row's lower case)
  const fixed = fixedRefusalOf(room);
  const fixedWord = fixed === null ? null : `${fixed.charAt(0).toLowerCase()}${fixed.slice(1)}`;
  if (room.note === 'no-ram') {
    const word = fixedWord ?? words().row.lacksRam;
    return {
      ...base,
      word,
      more: [words().row.needs(memorySize(room.needMb), memorySize(room.freeMb))],
      action: actionOf(part, word),
    };
  }
  // the numbers are the tooltip's; when the helper holds the card, the tip's holders line already names it with its size
  const llm = room.holders.some((holder) => holder.who === 'llm' && holder.mb > 0);
  return {
    ...base,
    word: fixedWord ?? words().row.noRoomHere,
    more: llm ? [] : [words().row.needsApprox(memorySize(room.needMb), memorySize(room.freeMb))],
    action: actionOf(part),
  };
}

/** A load's clock on its line: «8s» while the engine starts, «12s з ≈ 30s» from a disk read with its expectation. */
function timingOf(part: MemoryPart, phase: 'engine' | 'disk' | 'vram', now: number): string[] {
  if (part.loading === null) {
    return [];
  }
  const elapsed = secondsSince(part.loading.startedAt, now);
  const expectSec = phase === 'disk' ? part.loading.expectSec : null;
  return [
    expectSec === null
      ? formatSeconds(elapsed)
      : words().row.elapsedOf(formatSeconds(elapsed), formatSeconds(expectSec)),
  ];
}

/** A part being loaded: the engine's start, a disk read, or the move into VRAM with its share. */
function loadingRow(part: MemoryPart, name: string, now: number): PartRow {
  const phase = part.loading?.phase ?? 'vram';
  const done = part.loading?.doneMb ?? null;
  const expected = part.sizeMb;
  const word = {
    engine: words().row.start,
    disk: words().row.diskRead,
    vram: words().row.toVram,
  }[phase];
  if (phase !== 'vram' || done === null || expected === null) {
    return {
      ...baseOf(part, name),
      tone: 'busy',
      word,
      figures: timingOf(part, phase, now),
      indeterminate: phase !== 'vram',
      action: actionOf(part),
    };
  }
  return {
    ...baseOf(part, name),
    tone: 'busy',
    word,
    figures: [`${memorySize(done)} / ${memorySize(expected)}`],
    progress: expected > 0 ? Math.min(1, done / expected) : null,
    action: actionOf(part),
  };
}

/**
 * The weights of a part held in parts, VRAM first: «11GB | 4GB» on the row, and each number's tooltip says what and where.
 * Empty for a part held in one place.
 */
function splitOf(part: MemoryPart): SplitPart[] {
  if (placeNow(part) !== 'split') {
    return [];
  }
  const vram = part.vramMb ?? 0;
  const ram = part.ramMb ?? Math.max(0, (part.sizeMb ?? 0) - vram);
  return [
    { text: memorySize(vram), tip: words().row.inVram(memorySize(vram)), icon: PLACE_ICONS.vram },
    { text: memorySize(ram), tip: words().row.inRam(memorySize(ram)), icon: PLACE_ICONS.ram },
  ];
}

/** Where a loaded part sits, in words, for its tooltip (the line draws an icon before the size instead): RAM or VRAM; an unproven RAM figure carries «≈». */
function placeWord(part: MemoryPart): string {
  switch (placeNow(part)) {
    case 'ram':
      return part.ramApprox ? words().row.placeRamApprox : words().row.placeRam;
    case 'split':
      // a part in parts says no place word: its two weights are on the row (`splitOf`)
      return '';
    default:
      return words().row.placeVram;
  }
}

/** The helper that computes on the processor because the card has no room (at «Авто»): the one place that stays a word on the line, since it says how it runs, not only where it sits; empty otherwise. */
const onProcessor = (part: MemoryPart): string[] =>
  part.role === 'llm' && part.where === 'auto' && placeNow(part) === 'ram'
    ? [w().web.entities.environment.hardware.onProcessor]
    : [];

/** A loaded part a job or the LLM is using: the size, «працює», what it does and its place; the other side's work is named by its side. */
function usedRow(part: MemoryPart, base: PartRow): PartRow {
  if (part.use?.kind === 'llm') {
    // «[card] 4,1GB | працює | пише промт»
    return {
      ...base,
      lead: sizeOf(part),
      word: words().working,
      figures: [
        part.use.doing === 'read' ? words().row.reads : words().row.writes,
        ...onProcessor(part),
        ...unchosenFigures(part),
      ],
    };
  }
  if (part.use?.kind === 'other') {
    // the other side's work: that it works, never what it is; the side is named in the figure's place
    return {
      ...base,
      lead: sizeOf(part),
      word: words().working,
      figures: [otherSideName(), ...onProcessor(part), ...unchosenFigures(part)],
    };
  }
  const loras =
    part.use?.kind === 'job' && part.use.loras > 0 ? [`+${String(part.use.loras)} LoRA`] : [];
  // a job's line names no step (the queue says it): «[card] 6,9GB | працює | +2 LoRA»
  return {
    ...base,
    lead: sizeOf(part),
    word: words().working,
    figures: [...onProcessor(part), ...loras, ...unchosenFigures(part)],
  };
}

/** A loaded part's facts (its size, what it does, whether the chosen model names it) and the control that moves it; `loadedRow` sets what the line keeps. */
function loadedRowOf(part: MemoryPart, name: string): PartRow {
  const now = placeNow(part);
  const base = {
    ...baseOf(part, name),
    action: actionOf(part),
    tail: causeTail(part.cause),
    place: now === 'split' ? null : PLACE_ICONS[now],
  };
  if (part.use !== null) {
    return usedRow(part, base);
  }
  if (part.stale) {
    return {
      ...base,
      lead: sizeOf(part),
      word: words().row.causes.settings,
      figures: unchosenFigures(part),
    };
  }
  return {
    ...base,
    lead: sizeOf(part),
    word: onProcessor(part)[0] ?? '',
    figures: unchosenFigures(part),
  };
}

/**
 * A loaded part's row: line 2 holds only the icon of the device and the weight (one held in parts writes its two weights), and the side that works with a part the other side uses;
 * the place's words, what the part does and the rest of its facts are the tooltip's.
 */
function loadedRow(part: MemoryPart, name: string): PartRow {
  const row = loadedRowOf(part, name);
  const split = splitOf(part);
  const place = placeWord(part);
  const said = [row.word, ...row.figures].filter((fact) => fact !== '');
  return {
    ...row,
    ...(split.length === 0 ? {} : { lead: [], split }),
    word: '',
    // the other side's work is the one fact the line keeps: whose it is, beside the size (the tooltip says it too)
    figures: part.use?.kind === 'other' ? [otherSideName()] : [],
    more: [...(place === '' ? [] : [place]), ...(said.length === 0 ? [] : [said.join(' | ')])],
  };
}

/**
 * The one word of a failed part, wherever it is told (the row, the gallery's tile of a job that waits for it): the helper did
 * not start, any other part did not load.
 */
export function failedWord(role: MemoryRole): string {
  return role === 'llm' ? words().row.helperFailed : words().row.partFailed;
}

/**
 * The row's words, figures and buttons for one part (the state table). `name` is the group's name for the row
 * (`namesOf`); alone it is the part's own. A failed part names its failure and offers the load again; a moving one shows its
 * phase and cannot be moved until it ends.
 */
function stateRowOf(part: MemoryPart, now: number, name: string): PartRow {
  switch (part.state) {
    case 'failed':
      return {
        ...baseOf(part, name),
        tone: 'danger',
        word: failedWord(part.role),
        figures: part.error === undefined ? [] : [failureWord(part.error, part.role)],
        link: failureLink(part.role),
        action: actionOf(part),
      };
    case 'waiting':
      return {
        ...baseOf(part, name),
        tone: 'busy',
        lead: sizeOf(part),
        word: words().state.waiting,
        tail: causeWords(part.cause),
        action: actionOf(part),
      };
    case 'loading':
      return loadingRow(part, name, now);
    case 'offloading':
      return {
        ...baseOf(part, name),
        tone: 'busy',
        lead: sizeOf(part),
        word: words().state.offloading,
        tail: causeWords(part.cause),
      };
    case 'unloading':
      return {
        ...baseOf(part, name),
        tone: 'busy',
        lead: sizeOf(part),
        word: words().state.unloading,
      };
    case 'loaded':
      return loadedRow(part, name);
    case 'absent':
    default:
      return absentRow(part, name);
  }
}

/**
 * The row of one part, or of a unit of parts read as one (`unitsOf`): the words, figures and buttons of the state table, the
 * `keys` every act of the row takes (the part's own alone). `name` is the group's name for the row (`namesOf`); alone it is the part's own.
 */
export function rowOf(
  part: MemoryPart,
  now: number = Date.now(),
  name = nameOf(part),
  keys: readonly MemoryPartKey[] = [part.key],
): PartRow {
  return { ...stateRowOf(part, now, name), keys: [...keys] };
}

/** Line 2 as one string: the size (or the weights of a part in parts), the word and the figures, joined by hairlines (« | »); a part with nothing to say is left out. */
export function lineOf(row: PartRow): string {
  const size = row.split.length > 0 ? row.split.map((part) => part.text) : row.lead;
  return [...size, row.word, ...row.figures].filter((part) => part !== '').join(' | ');
}

/** The room, in characters of line 2, that each button beyond the two (a failed row's settings, a stale helper's restart) takes from the trailing column. */
const EXTRA_BUTTON_CHARS = 4;

/**
 * Line 2 cut to `limit` characters (the window's overflow rule): the figures after the first drop from the end. The size, the word and
 * the first figure never drop. A failed row's settings button and a stale helper's restart sit in the trailing column and narrow the line, so their room
 * (`EXTRA_BUTTON_CHARS` each) comes out of the budget first.
 */
export function fitRow(row: PartRow, limit: number): PartRow {
  const figures = [...row.figures];
  const extra = (row.link === null ? 0 : 1) + (row.action.restart === null ? 0 : 1);
  const room = limit - extra * EXTRA_BUTTON_CHARS;
  const join = (): string => lineOf({ ...row, figures });
  while (join().length > room && figures.length > 1) {
    figures.pop();
  }
  return { ...row, figures };
}

/**
 * A row while its data cannot be trusted: it keeps its last line, in the tertiary tone, and its trailing slot is empty
 * (the slot is held), so nothing can be asked of a studio that does not answer. A danger word stays red: it was true.
 */
export function dimRow(row: PartRow): PartRow {
  return { ...row, tone: row.tone === 'danger' ? 'danger' : 'tertiary', action: NO_ACTION };
}

/** The same row while the data is old (the probe did not answer): the tone steps down, the action stays as the state has it. */
export function agedRow(row: PartRow): PartRow {
  return { ...row, tone: row.tone === 'danger' ? 'danger' : 'tertiary' };
}

/** What the bar under a block of the memory window does: nothing (only its slot stays), travels (a wait with no figure) or fills to a share. */
export type BlockBar = 'none' | 'travel' | 'value';

/** The bar under a row's line 2: it fills to the load's share, travels for a load that does not say how far, or only its slot stays. */
export const barOf = (row: Pick<PartRow, 'progress' | 'indeterminate'>): BlockBar =>
  row.progress !== null ? 'value' : row.indeterminate ? 'travel' : 'none';
