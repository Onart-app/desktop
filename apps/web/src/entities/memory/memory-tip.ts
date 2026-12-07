import { w } from '../../shared/i18n/index.ts';
import { firstAndMore } from './memory-holders.ts';
import { causeNames, clockOf, lineOf, memorySize } from './memory-rows.ts';

import type { PartRow } from './memory-rows.ts';
import type { MemoryPart, ModelMemory, ResidencyState, Room } from '@onart/contracts';

const words = () => w().web.entities.memory;

/** What a residency state is called in a tooltip's history of transitions. */
const stateWords = (): Readonly<Record<ResidencyState, string>> => w().web.entities.memory.state;

/** How many past transitions a row's tooltip lists. */
const TIP_TRANSITIONS = 3;

/** The way out a row with no room in RAM names in its tooltip: nothing loads until something else leaves memory. */
const noRamWayOut = (): string => words().fit.freeRam;

/**
 * Who holds the VRAM a refused load lacked, in one short line: at most the first other program and «ще N», never
 * the whole list, and the studio's own helper when it holds some. Null when the refusal names nobody.
 */
function holdersLine(room: Room): string | null {
  const others = firstAndMore(
    room.holders.filter((holder) => holder.who === 'others').flatMap((one) => one.names),
  );
  const llm = room.holders.find((holder) => holder.who === 'llm' && holder.mb > 0);
  const parts = [
    ...(others === null ? [] : [words().holders.holds(others)]),
    ...(llm === undefined ? [] : [words().holders.holdsLlm(memorySize(llm.mb))]),
  ];
  return parts.length === 0 ? null : parts.join('; ');
}

/** A file name has an extension; a bare id (the stub's «stub») does not, and a tooltip never leads with one. */
const isFileName = (text: string): boolean => /\.[A-Za-z0-9]{1,12}$/.test(text);

/** One past transition of a part: its clock, who did it (a word, null when none) and the whole line. */
interface Move {
  clock: string;
  by: string | null;
  text: string;
}

/** The last `TIP_TRANSITIONS` transitions of the row's parts, the newest first. */
function movesOf(keys: readonly string[], transitions: ModelMemory['transitions']): Move[] {
  return transitions
    .filter((one) => keys.includes(one.key))
    .slice(-TIP_TRANSITIONS)
    .reverse()
    .map((one) => {
      const word = causeNames()[one.cause.kind];
      const by =
        one.cause.kind === 'agent'
          ? one.cause.by === undefined
            ? words().row.agent
            : words().row.agentNamed(one.cause.by)
          : word;
      const clock = clockOf(one.cause.at);
      const move = `${stateWords()[one.from]} → ${stateWords()[one.to]}`;
      return { clock, by, text: [clock, move, ...(by === null ? [] : [by])].join(' | ') };
    });
}

/** The parts of line 2 the fit dropped from the row as drawn: what the screen does not already say. */
function droppedOf(row: PartRow, shown: PartRow): string[] {
  const onScreen = new Set(lineOf(shown).split(' | '));
  const facts = lineOf(row)
    .split(' | ')
    .filter((fact) => fact !== '' && !onScreen.has(fact));
  return facts.length > 0 ? [facts.join(' | ')] : [];
}

/** The row's last cause and its clock as one line, unless the newest transition already says both (the bare line would repeat it). */
function causeLineOf(row: PartRow, newest: Move | undefined): string[] {
  const said = newest?.by === row.tail[0] && newest?.clock === row.tail[row.tail.length - 1];
  return row.tail.length === 0 || said ? [] : [row.tail.join(' | ')];
}

/**
 * A row's tooltip, which a finger's long press shows and the pointer finds on the size: it holds only what the row does not
 * already say, and no fact twice. First the model's name: its file when that is a real file name (the row's own name is a role or a short
 * title), else the row's name. Then the parts of line 2 the fit dropped (`shown` is the row as drawn, `row` the whole one), the last
 * cause and its clock (which line 2 does not carry) unless the newest transition below already says it, who holds the room of a refused
 * load, the way out of a lack of RAM and the last three transitions of the part, the newest first: «14:31 | у памʼяті → не в памʼяті |
 * звільнено місце». An agent's act names the agent.
 */
export function tipOf(
  part: Pick<MemoryPart, 'file' | 'name' | 'state' | 'room'>,
  row: PartRow,
  transitions: ModelMemory['transitions'],
  shown: PartRow = row,
): string {
  const moves = movesOf(row.keys, transitions);
  const source = part.file ?? part.name ?? row.name;
  const held = part.room === undefined ? null : holdersLine(part.room);
  const wayOut = part.state === 'absent' && part.room?.note === 'no-ram' ? [noRamWayOut()] : [];
  return [
    isFileName(source) ? source : row.name,
    ...droppedOf(row, shown),
    ...row.more,
    ...causeLineOf(row, moves[0]),
    ...(held === null ? [] : [held]),
    ...wayOut,
    ...moves.map((one) => one.text),
  ].join('\n');
}
